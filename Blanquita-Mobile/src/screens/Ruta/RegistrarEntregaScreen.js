import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  TouchableOpacity,
  Platform,
  TextInput,
} from 'react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { useRuta } from '../../context/RutaContext';
import { useLocation } from '../../context/LocationContext';
import { useNetwork } from '../../context/NetworkContext';
import { ScreenShell } from '../../components/common/ScreenShell';
import { Card } from '../../components/common/Card';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { ModalShell } from '../../components/common/ModalShell';
import { QuantityStepper } from '../../components/common/QuantityStepper';
import { SignaturePad } from '../../components/common/SignaturePad';
import { PhotoCapture } from '../../components/common/PhotoCapture';
import { ComprobanteModal } from '../../components/ruta/ComprobanteModal';
import { LogisticaApi } from '../../api/logisticaApi';
import { ClientesApi } from '../../api/clientesApi';
import { LocalDB } from '../../database/localDb';
import { SyncQueue } from '../../database/syncQueue';
import SyncService from '../../services/syncService';
import { obtenerODesarrollarIdDispositivo } from '../../services/secureStorage';
import { biometricAuthService } from '../../services/biometricAuthService';
import {
  calcularTotalEntrega,
  redondearDosDecimales,
} from '../../utils/calculoEntrega';
import {
  calcularPlanPagosPreview,
  esMetodoDigital,
} from '../../utils/paymentValidator';
import { obtenerFechaHoyBolivia } from '../../utils/fechas';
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
  Plus,
  Minus,
  PlusCircle,
  CheckCircle2,
  XCircle,
  Clock,
  Fingerprint,
  Calendar,
  ShieldCheck,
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
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { parada, pedido } = route.params || {};
  const {
    registrarEntrega,
    comprobanteActual,
    cerrarComprobante,
    inventarioCamion: inventarioContext,
    cargarInventarioCamion,
    asignacionActiva,
  } = useRuta() || {};
  const { location, getCurrentCoords } = useLocation() || {};
  const { isOnline = true } = useNetwork() || {};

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
  const [situacionExpandida, setSituacionExpandida] = useState(false);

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

    const baseItems =
      (Array.isArray(pedido?.items) && pedido.items.length > 0 ? pedido.items : null) ||
      (Array.isArray(parada?.items) && parada.items.length > 0 ? parada.items : null) ||
      (Array.isArray(parada?.productos_programados) && parada.productos_programados.length > 0 ? parada.productos_programados : null) ||
      (Array.isArray(parada?.PedidosPendientes) && parada.PedidosPendientes.length > 0 ? parada.PedidosPendientes : []);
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
  // 'COMPLETO' (todo hoy) | 'PARCIAL' (cuota inicial hoy + crédito) | 'CREDITO' (sin pago hoy o cuota inicial 0)
  const bloqueadoMora = Boolean(
    parada?.bloqueado_mora ||
      parada?.cliente?.bloqueado_mora ||
      Number(parada?.dias_mora ?? parada?.cliente?.dias_mora ?? 0) > 30
  );
  const diasMoraCliente = Number(parada?.dias_mora ?? parada?.cliente?.dias_mora ?? 0);
  const fechaHoyBolivia = useMemo(() => obtenerFechaHoyBolivia(), []);

  const [condicionPago, setCondicionPago] = useState('COMPLETO');
  const [metodoPago, setMetodoPago] = useState('EFECTIVO'); // 'EFECTIVO' | 'QR_TRANSFERENCIA' | 'MIXTO'
  const [creditoDecision, setCreditoDecision] = useState(() => (bloqueadoMora ? 'RECHAZAR' : 'ACEPTAR'));

  // Pagos en tramos (unificado Efectivo + QR / Transferencia)
  const [montoEfectivo, setMontoEfectivo] = useState(() => {
    if (payloadRechazado?.cobro?.pagos) {
      const p = payloadRechazado.cobro.pagos.find((x) => String(x.metodo).toUpperCase() === 'EFECTIVO');
      return p ? String(p.monto) : '';
    }
    return '';
  });
  const [montoQrTransf, setMontoQrTransf] = useState(() => {
    if (payloadRechazado?.cobro?.pagos) {
      const sumaDigital = payloadRechazado.cobro.pagos
        .filter((x) => esMetodoDigital(x.metodo))
        .reduce((acc, x) => acc + Number(x.monto || 0), 0);
      return sumaDigital > 0 ? String(sumaDigital) : '';
    }
    return '';
  });
  const [refQrTransf, setRefQrTransf] = useState('');
  const [fotoQrTransfUri, setFotoQrTransfUri] = useState(null);

  // Crédito y Plan de Pagos
  const [plazoDias, setPlazoDias] = useState('15');
  const [cuotasCredito, setCuotasCredito] = useState('1');

  // Biometría / Bloqueo de pantalla del dispositivo (PIN solo como respaldo si no hay bloqueo)
  const [tieneBloqueoDispositivo, setTieneBloqueoDispositivo] = useState(true);
  const [biometriaVerificada, setBiometriaVerificada] = useState(false);

  useEffect(() => {
    let activo = true;
    biometricAuthService
      .verificarDisponibilidad()
      .then((disp) => {
        if (activo) {
          setTieneBloqueoDispositivo(Boolean(disp?.disponible));
        }
      })
      .catch(() => {
        if (activo) setTieneBloqueoDispositivo(false);
      });
    return () => {
      activo = false;
    };
  }, []);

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

  // Agregar en lote todos los productos seleccionados (cantidad > 0) de una sola vez
  const handleAgregarProductosSeleccionados = () => {
    const seleccionados = productosDisponiblesCamion
      .map((prod) => {
        const presId = prod.presentacion_id || prod.IdPresentacion || prod.id;
        const qty = Math.floor(Number(cantidadesModalCamion[presId] || 0));
        return { prod, presId, qty };
      })
      .filter((x) => x.qty > 0);

    if (seleccionados.length === 0) return;

    setItems((prev) => {
      const next = [...prev];
      const ahora = Date.now();

      for (const { prod, presId, qty } of seleccionados) {
        const nombreProd = prod.producto_nombre || prod.nombre_producto || prod.nombre || `Producto #${presId}`;
        const precioProd = Number(
          prod.precio_vigente_actual ??
          prod.precio_vigente_carga ??
          prod.precio_unitario ??
          prod.precio ??
          0
        );
        const saldo = Number(
          prod.saldo_camion ??
          prod.cantidad_remanente ??
          prod.cantidad_disponible ??
          prod.cantidad ??
          0
        );
        if (saldo <= 0) continue;

        const idx = next.findIndex((it) => (it.presentacion_id || it.IdPresentacion || it.id) === presId);
        if (idx >= 0) {
          const existente = next[idx];
          const disponibleRestante = Math.max(0, saldo - Number(existente.cantidadAEntregar || 0));
          const incremento = Math.min(qty, disponibleRestante);
          if (incremento > 0) {
            next[idx] = {
              ...existente,
              cantidadAEntregar: Number(existente.cantidadAEntregar || 0) + incremento,
            };
          }
        } else {
          const cantidadFinal = Math.min(qty, saldo);
          if (cantidadFinal > 0) {
            next.push({
              id: `camion-${presId}-${ahora}`,
              presentacion_id: presId,
              id_presentacion: presId,
              producto_nombre: nombreProd,
              nombre_producto: nombreProd,
              codigo_presentacion: prod.codigo_presentacion || '',
              cantidadPedida: 0,
              cantidadYaEntregada: 0,
              cantidadPendiente: 0,
              cantidadAEntregar: cantidadFinal,
              precio_unitario: precioProd,
              stock_camion: saldo,
              es_bandeo: Boolean(prod.es_bandeo),
              valor_bandeo: Number(prod.valor_bandeo || 0),
              es_agregado_camion: true,
            });
          }
        }
      }

      autoSugerirSituacion(next);
      return next;
    });

    setCantidadesModalCamion({});
    setBusquedaModalCamion('');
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
    setSituacionExpandida(false);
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
    if (esMetodoDigital(metodoPago)) {
      setMontoQrTransf(totalRedondeado > 0 ? totalRedondeado.toFixed(2) : '');
      setMontoEfectivo('');
    } else {
      setMontoEfectivo(totalRedondeado > 0 ? totalRedondeado.toFixed(2) : '');
      setMontoQrTransf('');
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
        setMontoQrTransf('');
      } else if (esMetodoDigital(metodoPago)) {
        setMontoQrTransf(totalMontoEntrega > 0 ? totalMontoEntrega.toFixed(2) : '');
        setMontoEfectivo('');
      }
    } else if (condicionPago === 'CREDITO') {
      setMontoEfectivo('');
      setMontoQrTransf('');
    }
  }, [condicionPago, metodoPago, totalMontoEntrega]);

  // Cálculos de importes de pago
  const efNum = parseFloat(montoEfectivo) || 0;
  const qrTransfNum = parseFloat(montoQrTransf) || 0;
  const totalPagadoAhora = redondearDosDecimales(efNum + qrTransfNum);

  const cobroExcedeEntrega = totalPagadoAhora > (totalMontoEntrega + 0.05);
  const excedenteMonto = cobroExcedeEntrega ? redondearDosDecimales(totalPagadoAhora - totalMontoEntrega) : 0;
  const excedenteJustificado = saldoAFavorHabilitado && motivoExcedente.trim().length > 0;

  const saldoCreditoCalculado = useMemo(() => {
    if (condicionPago === 'COMPLETO') return 0;
    if (condicionPago === 'CREDITO') return totalMontoEntrega;
    return Math.max(0, redondearDosDecimales(totalMontoEntrega - totalPagadoAhora));
  }, [condicionPago, totalMontoEntrega, totalPagadoAhora]);

  const planPagosPreview = useMemo(() => {
    if (saldoCreditoCalculado <= 0 || creditoDecision !== 'ACEPTAR' || bloqueadoMora) {
      return [];
    }
    return calcularPlanPagosPreview({
      saldo: saldoCreditoCalculado,
      cuotas: parseInt(cuotasCredito, 10) || 1,
      plazoDias: parseInt(plazoDias, 10) || 15,
    });
  }, [saldoCreditoCalculado, cuotasCredito, plazoDias, creditoDecision, bloqueadoMora]);

  // Validación estricta de comprobante obligatorio para QR / Transferencia (directo o dentro de Mixto)
  const faltaFotoQrTransf = qrTransfNum > 0 && !fotoQrTransfUri;
  const faltaFotoObligatoria = faltaFotoQrTransf;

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
      if (bloqueadoMora || creditoDecision !== 'ACEPTAR') return false;
      return totalPagadoAhora > 0 && totalPagadoAhora < totalMontoEntrega;
    }
    if (condicionPago === 'CREDITO') {
      if (bloqueadoMora || creditoDecision !== 'ACEPTAR') return false;
      return totalPagadoAhora === 0;
    }
    return false;
  }, [
    condicionPago,
    totalMontoEntrega,
    totalPagadoAhora,
    cobroExcedeEntrega,
    excedenteJustificado,
    bloqueadoMora,
    creditoDecision,
  ]);

  const handleVerificarBiometriaChofer = async () => {
    const res = await biometricAuthService.autenticarOperacion(
      'Confirmar identidad del chofer para esta entrega'
    );
    if (res.exito) {
      setBiometriaVerificada(true);
      return true;
    }
    if (res.noDisponible) {
      setTieneBloqueoDispositivo(false);
    } else if (!res.cancelado && res.error) {
      Alert.alert('Verificación de Identidad', res.error);
    }
    return false;
  };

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

    if (saldoCreditoCalculado > 0 && bloqueadoMora) {
      Alert.alert(
        'Cliente Bloqueado por Mora',
        'Este cliente supera los 30 días de mora. No se puede otorgar nuevo crédito en esta entrega.'
      );
      return;
    }

    if (saldoCreditoCalculado > 0 && creditoDecision !== 'ACEPTAR') {
      Alert.alert(
        'Crédito Rechazado',
        'Debes aceptar el crédito para continuar con saldo pendiente, o cambia a Pago Completo.'
      );
      return;
    }

    if (faltaFotoObligatoria) {
      Alert.alert(
        'Comprobante Obligatorio',
        'Debe tomar o adjuntar la fotografía del comprobante para pagos por QR / Transferencia.'
      );
      return;
    }

    if (!firmaChofer) {
      Alert.alert('Firma del Chofer Requerida', 'El chofer debe estampar su firma digital táctil obligatoria.');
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

    // Confirmación de identidad del chofer con huella/bloqueo del celular (PIN solo si el dispositivo no tiene bloqueo)
    if (tieneBloqueoDispositivo) {
      if (!biometriaVerificada) {
        const autorizado = await handleVerificarBiometriaChofer();
        if (!autorizado) {
          return;
        }
      }
    } else if (!pinChofer || pinChofer.trim().length < 4) {
      Alert.alert('PIN de Chofer Requerido', 'Debe ingresar su PIN de autorización de 4 a 6 dígitos como respaldo.');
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

    // Construcción del bloque cobro unificado (Efectivo + QR / Transferencia)
    const listaPagos = [];
    if (efNum > 0) {
      listaPagos.push({
        metodo: 'EFECTIVO',
        monto: efNum,
        numero_referencia: null,
        id_comprobante_archivo: null,
      });
    }
    if (qrTransfNum > 0) {
      listaPagos.push({
        metodo: 'QR_TRANSFERENCIA',
        monto: qrTransfNum,
        numero_referencia: refQrTransf.trim() || `QRT-${Date.now().toString().slice(-6)}`,
        id_comprobante_archivo: null,
        foto_uri: fotoQrTransfUri,
      });
    }

    const dias = Math.max(1, parseInt(plazoDias, 10) || 15);
    const numCuotas = Math.max(1, parseInt(cuotasCredito, 10) || 1);
    const fechaVencStr =
      planPagosPreview[planPagosPreview.length - 1]?.fecha_programada ||
      (() => {
        const fv = new Date();
        fv.setDate(fv.getDate() + dias);
        return fv.toISOString().split('T')[0];
      })();

    const bloqueCobro = {
      monto_total: totalMontoEntrega,
      pagos: listaPagos,
      credito:
        saldoCreditoCalculado > 0
          ? {
              saldo: saldoCreditoCalculado,
              cuota_inicial: totalPagadoAhora,
              plazo_dias: dias,
              cuotas: numCuotas,
              fecha_vencimiento: fechaVencStr,
              aceptar_credito: true,
              plan_pagos: planPagosPreview,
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
      pin_chofer: tieneBloqueoDispositivo ? null : pinChofer.trim(),
      metodo_autorizacion_chofer: tieneBloqueoDispositivo ? 'BIOMETRIA_DISPOSITIVO' : 'PIN_RESPALDO',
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
          pin_chofer: tieneBloqueoDispositivo ? null : pinChofer.trim(),
          metodo_autorizacion_chofer: tieneBloqueoDispositivo ? 'BIOMETRIA_DISPOSITIVO' : 'PIN_RESPALDO',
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

  const situacionActualObj =
    OPCIONES_SITUACION.find((o) => o.clave === situacionVisita) || OPCIONES_SITUACION[0];
  const SituacionActualIcono = situacionActualObj.icono;

  return (
    <ScreenShell
      title="Entrega y Cobro"
      subtitle={parada?.cliente?.razon_social || parada?.NombreCliente || 'Punto de Venta'}
      headerProps={{ showBackButton: true }}
      keyboardAvoiding
    >
      <ScrollView
        scrollEnabled={scrollEnabled}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Banner de Modo Corrección de Error 422 del Servidor */}
        {modoCorreccion && (
          <View style={styles.bannerModoCorreccion}>
            <AlertTriangle size={20} color={colors.danger} style={{ marginRight: 10 }} />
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

        {/* Fila compacta de estado GPS (1 línea) */}
        <View
          style={[
            styles.gpsInlineRow,
            !location && styles.gpsInlineRowAlert,
          ]}
        >
          <MapPin
            size={15}
            color={location ? colors.success : colors.warning}
          />
          <Text
            style={[
              styles.gpsInlineText,
              { color: location ? colors.textSecondary : colors.warning },
            ]}
            numberOfLines={1}
          >
            {location ? 'GPS listo' : 'Sin señal GPS'}
          </Text>
          <TouchableOpacity
            style={styles.gpsInlineRefreshBtn}
            onPress={handleRefrescarGps}
            disabled={gettingGps}
            accessibilityRole="button"
            accessibilityLabel="Refrescar ubicación GPS"
          >
            <RotateCw size={14} color={location ? colors.textMuted : colors.warning} />
            {!location && (
              <Text style={[styles.gpsInlineRetryText, { color: colors.warning }]}>
                Reintentar
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* PASO 1 — Productos y Cantidades 100% Editables */}
        <Card title="Productos a Entregar" icon={PackageCheck} style={styles.cardSection}>
          {items.length === 0 ? (
            <View style={styles.modalSinStockCaja}>
              <Text style={styles.modalSinStockTexto}>
                Este cliente no tiene productos pedidos. Agrega productos desde el stock del camión.
              </Text>
            </View>
          ) : (
            items.map((item, index) => {
              const itemCamion = inventarioCamion.find(
                (s) => (s.presentacion_id || s.IdPresentacion || s.id) === item.presentacion_id
              );
              const saldoCamion = Number(
                itemCamion?.saldo_camion ?? itemCamion?.cantidad_disponible ?? itemCamion?.cantidad ?? 0
              );
              const subtotalItem = item.es_bandeo ? 0 : item.cantidadAEntregar * item.precio_unitario;

              const cantEsperada = item.cantidadEsperada ?? item.cantidadPedida ?? 0;
              const esPidioMas =
                !item.es_agregado_camion &&
                cantEsperada > 0 &&
                item.cantidadAEntregar > cantEsperada;
              const esPidioMenos =
                !item.es_agregado_camion &&
                cantEsperada > 0 &&
                item.cantidadAEntregar < cantEsperada;
              const topeTodo = Math.min(
                item.cantidadPedida > 0 ? item.cantidadPedida : saldoCamion,
                saldoCamion
              );
              const etiquetaPedido =
                cantEsperada > 0
                  ? `${cantEsperada} ${item.unidad || 'paq.'}`
                  : item.etiquetaEsperada || 'Sin pedido';

              return (
                <View key={item.id} style={styles.itemBox}>
                  {/* Fila 1: Nombre + Precio + Pill compacto solo si modificado */}
                  <View style={styles.itemHeader}>
                    <View style={styles.itemTitleWrap}>
                      <Text style={styles.itemTitle} numberOfLines={2}>
                        {item.producto_nombre}
                      </Text>
                      {item.es_agregado_camion && (
                        <View style={styles.badgeAgregadoCamion}>
                          <Text style={styles.badgeAgregadoCamionText}>Camión</Text>
                        </View>
                      )}
                      {esPidioMas && (
                        <View style={styles.badgePidioMas}>
                          <Text style={styles.badgePidioMasText}>Pidió más</Text>
                        </View>
                      )}
                      {esPidioMenos && (
                        <View style={styles.badgePidioMenos}>
                          <Text style={styles.badgePidioMenosText}>Parcial</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.itemPrice}>
                      Bs. {item.precio_unitario.toFixed(2)}
                    </Text>
                  </View>

                  {/* Fila 2: Metadatos compactos + nota bandeo opcional */}
                  <Text style={styles.itemMetaLine} numberOfLines={1}>
                    {!item.es_agregado_camion ? `Pedido: ${etiquetaPedido} · ` : ''}
                    Stock: {saldoCamion}
                    {item.codigo_presentacion ? ` · ${item.codigo_presentacion}` : ''}
                  </Text>

                  {(item.es_bandeo || item.valor_bandeo > 0) && (
                    <View style={styles.bandeoBadge}>
                      <Gift size={12} color={colors.warning} />
                      <Text style={styles.bandeoText}>Cortesía bandeo (Bs. 0.00)</Text>
                    </View>
                  )}

                  {/* Fila 3: Stepper a la izquierda, 0/Todo + Subtotal a la derecha */}
                  <View style={styles.itemControlsRow}>
                    <View style={styles.stepperDirectoRow}>
                      <TouchableOpacity
                        style={[
                          styles.stepperBotonMenos,
                          item.cantidadAEntregar <= 0 && styles.stepperBotonMenosDisabled,
                        ]}
                        onPress={() => handleDecrementarCantidad(index)}
                        disabled={item.cantidadAEntregar <= 0}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Disminuir cantidad"
                      >
                        <Minus
                          size={18}
                          color={
                            item.cantidadAEntregar <= 0
                              ? colors.isDark
                                ? '#991B1B'
                                : '#F87171'
                              : colors.isDark
                              ? '#FCA5A5'
                              : '#DC2626'
                          }
                        />
                      </TouchableOpacity>

                      <TextInput
                        style={styles.stepperInputNumerico}
                        value={String(item.cantidadAEntregar)}
                        onChangeText={(val) => handleCambiarCantidadAEntregar(index, val)}
                        keyboardType="numeric"
                        selectTextOnFocus
                        accessibilityLabel={`Cantidad a entregar de ${item.producto_nombre}`}
                      />

                      <TouchableOpacity
                        style={styles.stepperBotonMas}
                        onPress={() => handleIncrementarCantidad(index)}
                        disabled={item.cantidadAEntregar >= saldoCamion}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Aumentar cantidad"
                      >
                        <Plus
                          size={18}
                          color={
                            item.cantidadAEntregar >= saldoCamion ? colors.textMuted : colors.text
                          }
                        />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.itemRightControls}>
                      <View style={styles.quickToggleGroup}>
                        <TouchableOpacity
                          style={[styles.quickBtn, item.cantidadAEntregar === 0 && styles.quickBtnActive]}
                          onPress={() => handleFijarCantidad(index, 0)}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Poner en cero ${item.producto_nombre}`}
                        >
                          <Text
                            style={[
                              styles.quickBtnText,
                              item.cantidadAEntregar === 0 && styles.quickBtnTextActive,
                            ]}
                          >
                            0
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.quickBtn,
                            topeTodo > 0 &&
                              item.cantidadAEntregar === topeTodo &&
                              styles.quickBtnActive,
                          ]}
                          onPress={() => handleFijarCantidad(index, topeTodo)}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`Entregar todo ${item.producto_nombre}`}
                        >
                          <Text
                            style={[
                              styles.quickBtnText,
                              topeTodo > 0 &&
                                item.cantidadAEntregar === topeTodo &&
                                styles.quickBtnTextActive,
                            ]}
                          >
                            Todo
                          </Text>
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.subtotalNum}>Bs. {subtotalItem.toFixed(2)}</Text>
                    </View>
                  </View>
                </View>
              );
            })
          )}

          <TouchableOpacity
            style={styles.btnAgregarProductoCamion}
            onPress={handleAbrirModalAgregarCamion}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <PlusCircle size={18} color={colors.primaryText} style={{ marginRight: 8 }} />
            <Text style={styles.btnAgregarProductoCamionTexto}>
              Agregar producto del camión
            </Text>
          </TouchableOpacity>

          <View style={styles.totalBox}>
            <View>
              <Text style={styles.totalBoxLabel}>Bultos a entregar</Text>
              <Text style={styles.totalBoxBultos}>{totalBultosAEntregar} paquetes</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.totalBoxLabel}>Total entrega</Text>
              <Text style={styles.totalBoxAmount}>Bs. {totalMontoEntrega.toFixed(2)}</Text>
            </View>
          </View>
        </Card>

        {/* PASO 2 — Situación de la Visita (compacta por defecto, expandible con "Cambiar") */}
        <Card style={styles.cardSection}>
          <View style={styles.situacionCompactRow}>
            <SituacionActualIcono size={16} color={colors.primaryText} />
            <View style={styles.situacionCompactInfo}>
              <Text style={styles.situacionCompactLabel}>Situación de la visita</Text>
              <Text style={styles.situacionCompactValue}>{situacionActualObj.etiqueta}</Text>
            </View>
            <TouchableOpacity
              style={styles.btnCambiarSituacion}
              onPress={() => setSituacionExpandida((prev) => !prev)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityState={{ expanded: situacionExpandida }}
            >
              <Text style={styles.btnCambiarSituacionText}>
                {situacionExpandida ? 'Cerrar' : 'Cambiar'}
              </Text>
            </TouchableOpacity>
          </View>

          {situacionExpandida && (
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
                    accessibilityRole="radio"
                    accessibilityState={{ selected: activo }}
                  >
                    <IconoOpc
                      size={16}
                      color={
                        activo
                          ? '#FFFFFF'
                          : esAlertaReprogramar
                          ? colors.danger
                          : colors.textSecondary
                      }
                      style={{ marginRight: 6 }}
                    />
                    <Text
                      style={[
                        styles.chipSituacionTexto,
                        activo && styles.chipSituacionTextoActivo,
                        !activo && esAlertaReprogramar && { color: colors.danger, fontWeight: '800' },
                      ]}
                    >
                      {opc.etiqueta}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </Card>

          {/* PASO 3 — Condición de Pago */}
          <Card title="Condición y Método de Pago" icon={DollarSign} style={styles.cardSection}>
            <View style={styles.fechaSugerenciaRow}>
              <Calendar size={13} color={colors.textMuted} />
              <Text style={styles.fechaSugerenciaText}>
                Fecha operación: {fechaHoyBolivia} · Total entrega: Bs. {totalMontoEntrega.toFixed(2)}
              </Text>
            </View>

            {bloqueadoMora && (
              <View style={styles.alertaMoraBanner}>
                <AlertTriangle size={18} color={colors.danger} />
                <Text style={styles.alertaMoraTexto}>
                  Cliente bloqueado por mora{diasMoraCliente > 0 ? ` (${diasMoraCliente} días)` : ' (> 30 días)'}. Solo se permite Pago Completo en esta entrega.
                </Text>
              </View>
            )}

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
                  bloqueadoMora && styles.condicionBtnBloqueado,
                ]}
                disabled={bloqueadoMora}
                onPress={() => {
                  setCondicionPago('PARCIAL');
                  setCreditoDecision('ACEPTAR');
                }}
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
                  bloqueadoMora && styles.condicionBtnBloqueado,
                ]}
                disabled={bloqueadoMora}
                onPress={() => {
                  setCondicionPago('CREDITO');
                  setCreditoDecision('ACEPTAR');
                }}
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

            {condicionPago !== 'CREDITO' && (
              <View style={styles.metodosContainer}>
                <Text style={styles.subseccionTitulo}>
                  {condicionPago === 'PARCIAL' ? 'Cuota inicial hoy por:' : 'Método de cobro:'}
                </Text>
                <View style={styles.metodosGrid}>
                  {[
                    { id: 'EFECTIVO', label: 'Efectivo' },
                    { id: 'QR_TRANSFERENCIA', label: 'QR / Transferencia' },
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

                {/* Sugerencias rápidas de monto (Total exacto / 50%) */}
                {totalMontoEntrega > 0 && (
                  <View style={styles.sugerenciasMontoRow}>
                    <TouchableOpacity
                      style={styles.sugerenciaChip}
                      onPress={() => handleAjustarCobroAlTotal(totalMontoEntrega)}
                    >
                      <Text style={styles.sugerenciaChipText}>
                        Total exacto (Bs. {totalMontoEntrega.toFixed(2)})
                      </Text>
                    </TouchableOpacity>
                    {condicionPago === 'PARCIAL' && (
                      <TouchableOpacity
                        style={styles.sugerenciaChip}
                        onPress={() => handleAjustarCobroAlTotal(totalMontoEntrega / 2)}
                      >
                        <Text style={styles.sugerenciaChipText}>
                          50% inicial (Bs. {(totalMontoEntrega / 2).toFixed(2)})
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {(metodoPago === 'EFECTIVO' || metodoPago === 'MIXTO') && (
                  <Input
                    label="Monto en Efectivo (Bs.)"
                    keyboardType="numeric"
                    value={montoEfectivo}
                    onChangeText={setMontoEfectivo}
                    placeholder="0.00"
                    isNumeric
                  />
                )}

                {(esMetodoDigital(metodoPago) || metodoPago === 'MIXTO') && (
                  <View style={styles.bloquePagoElectronico}>
                    <Input
                      label="Monto QR / Transferencia (Bs.) *"
                      keyboardType="numeric"
                      value={montoQrTransf}
                      onChangeText={setMontoQrTransf}
                      placeholder="0.00"
                      isNumeric
                    />
                    <Input
                      label="N° de Referencia Bancaria / QR (Opcional)"
                      value={refQrTransf}
                      onChangeText={setRefQrTransf}
                      placeholder="Ej: QR-BNB-892341"
                    />
                    <PhotoCapture
                      titulo="Foto del Comprobante QR / Transferencia *"
                      obligatorio={qrTransfNum > 0}
                      fotoUri={fotoQrTransfUri}
                      onFotoCapturada={setFotoQrTransfUri}
                      onPhotoRemoved={() => setFotoQrTransfUri(null)}
                    />
                    {faltaFotoQrTransf && (
                      <View style={styles.alertaFotoRequerida}>
                        <AlertTriangle size={14} color={colors.danger} />
                        <Text style={styles.alertaFotoTexto}>
                          Foto de comprobante obligatoria para confirmar pago por QR / Transferencia.
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}

            {(condicionPago === 'PARCIAL' || condicionPago === 'CREDITO') && !bloqueadoMora && (
              <View style={styles.bloqueCredito}>
                <View style={styles.creditoHeader}>
                  <CreditCard size={18} color={colors.primaryText} />
                  <Text style={styles.creditoTitulo}>
                    Crédito solicitado: Bs. {saldoCreditoCalculado.toFixed(2)}
                  </Text>
                </View>

                <Text style={styles.creditoDecisionLabel}>
                  Decisión del chofer sobre otorgar crédito en este pedido:
                </Text>
                <View style={styles.creditoDecisionRow}>
                  <TouchableOpacity
                    style={[
                      styles.creditoDecisionBtn,
                      creditoDecision === 'ACEPTAR' && styles.creditoDecisionAceptarActivo,
                    ]}
                    onPress={() => setCreditoDecision('ACEPTAR')}
                    activeOpacity={0.8}
                  >
                    <CheckCircle2
                      size={15}
                      color={creditoDecision === 'ACEPTAR' ? '#FFFFFF' : colors.success}
                    />
                    <Text
                      style={[
                        styles.creditoDecisionBtnText,
                        creditoDecision === 'ACEPTAR'
                          ? { color: '#FFFFFF' }
                          : { color: colors.success },
                      ]}
                    >
                      Aceptar crédito
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.creditoDecisionBtn,
                      creditoDecision === 'RECHAZAR' && styles.creditoDecisionRechazarActivo,
                    ]}
                    onPress={() => {
                      setCreditoDecision('RECHAZAR');
                      setCondicionPago('COMPLETO');
                    }}
                    activeOpacity={0.8}
                  >
                    <XCircle
                      size={15}
                      color={creditoDecision === 'RECHAZAR' ? '#FFFFFF' : colors.danger}
                    />
                    <Text
                      style={[
                        styles.creditoDecisionBtnText,
                        creditoDecision === 'RECHAZAR'
                          ? { color: '#FFFFFF' }
                          : { color: colors.danger },
                      ]}
                    >
                      Rechazar crédito
                    </Text>
                  </TouchableOpacity>
                </View>

                {creditoDecision === 'ACEPTAR' && (
                  <>
                    <View style={styles.creditoInputsRow}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Input
                          label="Plazo (Días)"
                          keyboardType="numeric"
                          value={plazoDias}
                          onChangeText={setPlazoDias}
                          placeholder="15"
                          isNumeric
                        />
                        <View style={styles.quickPlanChipsRow}>
                          {['7', '15', '30'].map((d) => (
                            <TouchableOpacity
                              key={d}
                              style={[
                                styles.quickPlanChip,
                                plazoDias === d && styles.quickPlanChipActivo,
                              ]}
                              onPress={() => setPlazoDias(d)}
                            >
                              <Text
                                style={[
                                  styles.quickPlanChipText,
                                  plazoDias === d && styles.quickPlanChipTextActivo,
                                ]}
                              >
                                {d}d
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Input
                          label="N° de Cuotas"
                          keyboardType="numeric"
                          value={cuotasCredito}
                          onChangeText={setCuotasCredito}
                          placeholder="1"
                          isNumeric
                        />
                        <View style={styles.quickPlanChipsRow}>
                          {['1', '2', '3', '4'].map((c) => (
                            <TouchableOpacity
                              key={c}
                              style={[
                                styles.quickPlanChip,
                                cuotasCredito === c && styles.quickPlanChipActivo,
                              ]}
                              onPress={() => setCuotasCredito(c)}
                            >
                              <Text
                                style={[
                                  styles.quickPlanChipText,
                                  cuotasCredito === c && styles.quickPlanChipTextActivo,
                                ]}
                              >
                                {c}x
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    </View>

                    {/* Vista previa automática del Plan de Pagos */}
                    {planPagosPreview.length > 0 && (
                      <View style={styles.planPagosPreviewBox}>
                        <View style={styles.planPagosHeader}>
                          <Calendar size={14} color={colors.primaryText} />
                          <Text style={styles.planPagosTitle}>
                            Vista previa Plan de Pagos (Cuota inicial: Bs. {totalPagadoAhora.toFixed(2)})
                          </Text>
                        </View>
                        {planPagosPreview.map((cuota) => (
                          <View key={cuota.numero_cuota} style={styles.planPagosRow}>
                            <Text style={styles.planPagosCuotaLabel}>
                              Cuota #{cuota.numero_cuota} · {cuota.fecha_programada}
                            </Text>
                            <Text style={styles.planPagosCuotaMonto}>
                              Bs. {cuota.monto.toFixed(2)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </>
                )}
              </View>
            )}

            <View style={styles.resumenFinancieroCaja}>
              <View style={styles.resumenFinancieroFila}>
                <Text style={styles.resumenFinancieroEtiqueta}>Pagado ahora:</Text>
                <Text style={[styles.resumenFinancieroMonto, { color: colors.success }]}>
                  Bs. {totalPagadoAhora.toFixed(2)}
                </Text>
              </View>

              <View style={[styles.resumenFinancieroFila, styles.resumenFinancieroFilaFinal]}>
                <Text style={styles.resumenFinancieroEtiquetaTotal}>Saldo pendiente / crédito:</Text>
                <Text
                  style={[
                    styles.resumenFinancieroMontoTotal,
                    saldoCreditoCalculado > 0 && { color: colors.warning },
                  ]}
                >
                  Bs. {saldoCreditoCalculado.toFixed(2)}
                </Text>
              </View>
            </View>

            {cobroExcedeEntrega && (
              <View style={styles.alertaExcedenteCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                  <AlertTriangle size={20} color={colors.danger} style={{ marginRight: 8 }} />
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
                      {saldoAFavorHabilitado ? 'Saldo a favor activado' : '+ Saldo a favor del cliente'}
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
                      placeholderTextColor={colors.textMuted}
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

          {/* PASO 4 — Firmas */}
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
                <CheckCircle2 size={16} color={colors.success} style={{ marginRight: 6 }} />
                <Text style={styles.firmaOkText}>Firma del chofer registrada</Text>
              </View>
            )}
            {tieneBloqueoDispositivo ? (
              <View style={styles.biometriaConfirmBox}>
                <View style={styles.biometriaHeaderRow}>
                  {biometriaVerificada ? (
                    <ShieldCheck size={18} color={colors.success} />
                  ) : (
                    <Fingerprint size={18} color={colors.primaryText} />
                  )}
                  <Text
                    style={[
                      styles.biometriaStatusText,
                      { color: biometriaVerificada ? colors.success : colors.text },
                    ]}
                  >
                    {biometriaVerificada
                      ? 'Identidad verificada con huella / bloqueo del dispositivo'
                      : 'Confirmación con huella o bloqueo del celular (se solicitará al guardar)'}
                  </Text>
                </View>
                {!biometriaVerificada && (
                  <TouchableOpacity
                    style={styles.btnVerificarBio}
                    onPress={handleVerificarBiometriaChofer}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Verificar identidad del chofer con huella o bloqueo"
                  >
                    <Fingerprint size={16} color={colors.primaryText} />
                    <Text style={styles.btnVerificarBioText}>Verificar identidad ahora</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.inputLabelPin}>
                  PIN de Autorización del Chofer (respaldo sin bloqueo de pantalla) *
                </Text>
                <TextInput
                  style={styles.inputPin}
                  placeholder="PIN numérico (4-6 dígitos)"
                  placeholderTextColor={colors.textMuted}
                  value={pinChofer}
                  onChangeText={setPinChofer}
                  keyboardType="numeric"
                  secureTextEntry
                  maxLength={6}
                />
              </View>
            )}
          </Card>

          <Card title="2. Conformidad del Cliente Receptor *" icon={FileCheck2} style={styles.cardSection}>
            <TouchableOpacity
              style={styles.toggleNegativaRow}
              onPress={() => setClienteRechazaFirma(!clienteRechazaFirma)}
              activeOpacity={0.75}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: clienteRechazaFirma }}
            >
              <View
                style={[
                  styles.checkboxNegativa,
                  clienteRechazaFirma && styles.checkboxNegativaChecked,
                ]}
              >
                {clienteRechazaFirma && <Text style={styles.checkMark}>X</Text>}
              </View>
              <Text style={styles.toggleNegativaText}>El cliente no puede / rechaza firmar</Text>
            </TouchableOpacity>

            {clienteRechazaFirma ? (
              <View style={{ marginTop: 8 }}>
                <Text style={styles.inputLabelMotivo}>Motivo de Negativa (mínimo 10 caracteres) *</Text>
                <TextInput
                  style={styles.inputMotivoNegativa}
                  placeholder="Ej: Cliente sin tiempo / delegó recepción sin CI"
                  placeholderTextColor={colors.textMuted}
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
                    <CheckCircle2 size={16} color={colors.success} style={{ marginRight: 6 }} />
                    <Text style={styles.firmaOkText}>Firma del cliente receptor registrada</Text>
                  </View>
                )}
              </>
            )}
          </Card>
      </ScrollView>

      {/* BOTÓN FIJO INFERIOR SEGURO (DESIGN.md - Touch target >= 48px, Radio 4px) */}
      <View style={styles.bottomFixedBar}>
        <Button
          title={loading ? 'Procesando Entrega...' : 'Confirmar Entrega y Cobro'}
          icon={PackageCheck}
          variant="primary"
          size="large"
          loading={loading}
          disabled={loading || faltaFotoObligatoria || !balanceCorrecto}
          onPress={handleConfirmarEntregaYCobro}
          style={styles.btnConfirmarFijo}
        />
        <Text style={styles.offlineFirstAviso}>
          {!isOnline
            ? 'Se guardará en el teléfono para enviar luego'
            : `Total a registrar: Bs. ${totalMontoEntrega.toFixed(2)}`}
        </Text>
      </View>

      {/* MODAL: Selector múltiple para "+ Agregar productos del camión" */}
      {(() => {
        const seleccionEntries = Object.entries(cantidadesModalCamion).filter(
          ([, q]) => Number(q) > 0
        );
        const totalProdsSel = seleccionEntries.length;
        const totalBultosSel = seleccionEntries.reduce((acc, [, q]) => acc + Number(q || 0), 0);

        return (
          <ModalShell
            visible={modalAgregarCamionVisible}
            onClose={() => {
              setCantidadesModalCamion({});
              setBusquedaModalCamion('');
              setModalAgregarCamionVisible(false);
            }}
            title="Productos disponibles en camión"
            icon={Truck}
            keyboardAvoiding
            footer={
              <Button
                title={
                  totalProdsSel > 0
                    ? `Agregar (${totalProdsSel} ${totalProdsSel === 1 ? 'producto' : 'productos'} · ${totalBultosSel} bultos)`
                    : 'Selecciona cantidades para agregar'
                }
                variant="primary"
                disabled={totalProdsSel === 0}
                onPress={handleAgregarProductosSeleccionados}
              />
            }
          >
            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalSubtitulo}>
                Elige la cantidad de cada producto que deseas sumar y presiona Agregar al final:
              </Text>

              <TextInput
                style={styles.modalBuscadorInput}
                placeholder="Buscar producto por nombre o código..."
                placeholderTextColor={colors.textMuted}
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
                  const sinSaldoRestante = saldoRestanteReal <= 0;
                  const qtySel = Math.min(
                    Math.max(0, Number(cantidadesModalCamion[presId] ?? 0)),
                    saldoRestanteReal
                  );

                  return (
                    <View key={presId} style={styles.modalProductoFila}>
                      <View style={styles.modalProductoInfo}>
                        <Text style={styles.modalProductoNombre}>{nombre}</Text>
                        <Text style={styles.modalProductoMeta}>
                          Disponible: <Text style={styles.modalProductoMetaBold}>{saldoRestanteReal} bultos</Text> | Bs. {precio.toFixed(2)} c/u
                          {cantidadYaEnEntrega > 0 ? ` (ya en entrega: ${cantidadYaEnEntrega})` : ''}
                        </Text>
                      </View>

                      {sinSaldoRestante ? (
                        <Text style={styles.modalProductoMeta}>Agotado</Text>
                      ) : (
                        <QuantityStepper
                          value={qtySel}
                          min={0}
                          max={saldoRestanteReal}
                          step={1}
                          onChange={(val) =>
                            setCantidadesModalCamion((prev) => ({
                              ...prev,
                              [presId]: val,
                            }))
                          }
                          accessibilityPrefix={nombre}
                        />
                      )}
                    </View>
                  );
                });
              })()}
            </ScrollView>
          </ModalShell>
        );
      })()}

      {/* Modal de Comprobante Digital */}
      <ComprobanteModal
        visible={Boolean(comprobanteActual || comprobanteLocal)}
        comprobante={comprobanteActual || comprobanteLocal}
        onClose={handleCerrarComprobanteYVolver}
      />
    </ScreenShell>
  );
};

const createStyles = (colors) => {
  const activeBg = colors.isDark ? colors.primary : colors.primaryDark;
  return StyleSheet.create({
    content: {
      padding: 14,
      paddingBottom: 110,
    },
    cardSection: {
      marginBottom: 14,
      borderRadius: 4,
    },
    gpsInlineRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 8,
      marginBottom: 12,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSubtle,
    },
    gpsInlineRowAlert: {
      backgroundColor: colors.warningLight,
      borderColor: colors.warningBorder,
    },
    gpsInlineText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
    },
    gpsInlineRefreshBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 6,
      paddingVertical: 4,
      borderRadius: 4,
    },
    gpsInlineRetryText: {
      fontSize: 11.5,
      fontWeight: '700',
    },
    itemBox: {
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingVertical: 12,
    },
    itemHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: 8,
    },
    itemTitleWrap: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
    },
    itemTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    itemPrice: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    badgeAgregadoCamion: {
      backgroundColor: colors.primaryLight,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    badgeAgregadoCamionText: {
      fontSize: 10.5,
      fontWeight: '700',
      color: colors.primaryText,
    },
    badgePidioMas: {
      backgroundColor: colors.infoLight,
      borderWidth: 1,
      borderColor: colors.infoBorder,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    badgePidioMasText: {
      fontSize: 10.5,
      fontWeight: '700',
      color: colors.info,
    },
    badgePidioMenos: {
      backgroundColor: colors.warningLight,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    badgePidioMenosText: {
      fontSize: 10.5,
      fontWeight: '700',
      color: colors.warning,
    },
    itemMetaLine: {
      fontSize: 11.5,
      color: colors.textMuted,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    bandeoBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.warningLight,
      borderColor: colors.warningBorder,
      borderWidth: 1,
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: 4,
      marginTop: 6,
      gap: 6,
      alignSelf: 'flex-start',
    },
    bandeoText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.warning,
    },
    itemControlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 10,
      gap: 8,
    },
    stepperDirectoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    stepperBotonMenos: {
      minWidth: 44,
      minHeight: 44,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: colors.isDark ? '#EF4444' : '#DC2626',
      backgroundColor: colors.isDark ? '#450A0A' : '#FEE2E2',
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperBotonMenosDisabled: {
      borderColor: colors.isDark ? '#7F1D1D' : '#FECACA',
      backgroundColor: colors.isDark ? '#2A1215' : '#FEF2F2',
      opacity: 0.65,
    },
    stepperInputNumerico: {
      minWidth: 54,
      minHeight: 44,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 4,
      backgroundColor: colors.inputBg,
      textAlign: 'center',
      fontSize: 16,
      fontWeight: '800',
      color: colors.text,
      fontVariant: ['tabular-nums'],
      paddingHorizontal: 4,
    },
    stepperBotonMas: {
      minWidth: 44,
      minHeight: 44,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    itemRightControls: {
      alignItems: 'flex-end',
      gap: 4,
    },
    quickToggleGroup: {
      flexDirection: 'row',
      gap: 4,
    },
    quickBtn: {
      paddingHorizontal: 8,
      minHeight: 28,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickBtnActive: {
      backgroundColor: colors.primaryLight,
      borderColor: colors.primaryBorder,
    },
    quickBtnText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    quickBtnTextActive: {
      color: colors.primaryText,
    },
    subtotalNum: {
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    btnAgregarProductoCamion: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      backgroundColor: colors.primaryLight,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
      borderRadius: 4,
      marginTop: 12,
      paddingHorizontal: 14,
    },
    btnAgregarProductoCamionTexto: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primaryText,
    },
    totalBox: {
      marginTop: 14,
      paddingTop: 12,
      borderTopWidth: 1.5,
      borderTopColor: colors.borderStrong,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    totalBoxLabel: {
      fontSize: 11.5,
      color: colors.textMuted,
    },
    totalBoxBultos: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    totalBoxAmount: {
      fontSize: 19,
      fontWeight: '800',
      color: colors.primaryText,
      fontVariant: ['tabular-nums'],
    },
    situacionCompactRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    situacionCompactInfo: {
      flex: 1,
    },
    situacionCompactLabel: {
      fontSize: 11,
      color: colors.textMuted,
      fontWeight: '600',
    },
    situacionCompactValue: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.text,
      marginTop: 1,
    },
    btnCambiarSituacion: {
      paddingHorizontal: 10,
      minHeight: 34,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surfaceSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnCambiarSituacionText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.primaryText,
    },
    chipsSituacionGrid: {
      gap: 8,
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    chipSituacion: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 48,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 4,
      backgroundColor: colors.surfaceSubtle,
    },
    chipSituacionActivo: {
      backgroundColor: activeBg,
      borderColor: activeBg,
    },
    chipSituacionReprogramar: {
      borderColor: colors.dangerBorder,
      backgroundColor: colors.dangerLight,
    },
    chipSituacionTexto: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.text,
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
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      borderRadius: 4,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    condicionBtnActivo: {
      backgroundColor: activeBg,
      borderColor: activeBg,
    },
    condicionBtnTexto: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
      textAlign: 'center',
    },
    condicionBtnTextoActivo: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    subseccionTitulo: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,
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
      borderColor: colors.border,
      borderRadius: 4,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      paddingHorizontal: 2,
    },
    metodoBtnActivo: {
      borderColor: colors.primaryDark,
      backgroundColor: colors.primaryLight,
    },
    metodoBtnTexto: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.text,
      textAlign: 'center',
    },
    metodoBtnTextoActivo: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    bloquePagoElectronico: {
      marginTop: 8,
      padding: 10,
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.border,
    },
    alertaFotoRequerida: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.dangerLight,
      borderColor: colors.dangerBorder,
      borderWidth: 1,
      padding: 8,
      borderRadius: 4,
      marginTop: 6,
    },
    alertaFotoTexto: {
      fontSize: 11.5,
      color: colors.danger,
      flex: 1,
    },
    bloqueCredito: {
      marginTop: 10,
      padding: 10,
      backgroundColor: colors.infoLight,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.infoBorder,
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
      color: colors.info,
    },
    creditoInputsRow: {
      flexDirection: 'row',
    },
    resumenFinancieroCaja: {
      marginTop: 14,
      padding: 12,
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.borderStrong,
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
      borderTopColor: colors.border,
    },
    resumenFinancieroEtiqueta: {
      fontSize: 12.5,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    resumenFinancieroEtiquetaTotal: {
      fontSize: 13.5,
      fontWeight: '800',
      color: colors.text,
    },
    resumenFinancieroMonto: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    resumenFinancieroMontoTotal: {
      fontSize: 15,
      fontWeight: '900',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    firmaDesc: {
      fontSize: 12,
      color: colors.textMuted,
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
      color: colors.success,
    },
    bottomFixedBar: {
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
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
      color: colors.textMuted,
      marginTop: 6,
    },
    modalScroll: {
      maxHeight: 420,
    },
    modalScrollContent: {
      padding: 14,
    },
    modalSubtitulo: {
      fontSize: 12.5,
      color: colors.textMuted,
      marginBottom: 10,
      lineHeight: 18,
    },
    modalSinStockCaja: {
      padding: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalSinStockTexto: {
      fontSize: 13,
      color: colors.textMuted,
      textAlign: 'center',
    },
    modalProductoFila: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: 8,
    },
    modalProductoInfo: {
      flex: 1,
    },
    modalProductoNombre: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.text,
    },
    modalProductoMeta: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    modalProductoMetaBold: {
      fontWeight: '700',
      color: colors.primaryText,
    },
    modalBtnSumar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      minWidth: 92,
      backgroundColor: activeBg,
      borderRadius: 4,
      paddingHorizontal: 10,
    },
    modalBtnSumarExistente: {
      backgroundColor: colors.isDark ? '#0E6E92' : '#0F172A',
    },
    modalBtnDeshabilitado: {
      backgroundColor: colors.disabledBg,
      opacity: 0.65,
    },
    modalBtnSumarTexto: {
      fontSize: 12.5,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    modalBuscadorInput: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 4,
      backgroundColor: colors.inputBg,
      paddingHorizontal: 10,
      minHeight: 44,
      fontSize: 13,
      color: colors.text,
      marginBottom: 10,
    },
    modalCantidadRow: {
      marginTop: 8,
    },
    bannerModoCorreccion: {
      flexDirection: 'row',
      backgroundColor: colors.dangerLight,
      borderColor: colors.dangerBorder,
      borderWidth: 1,
      borderRadius: 4,
      padding: 12,
      marginBottom: 14,
      alignItems: 'flex-start',
    },
    bannerModoCorreccionTitulo: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.danger,
      marginBottom: 4,
    },
    bannerModoCorreccionTexto: {
      fontSize: 12.5,
      color: colors.textSecondary,
      lineHeight: 18,
    },
    alertaExcedenteCard: {
      marginTop: 14,
      backgroundColor: colors.dangerLight,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 4,
      padding: 12,
    },
    alertaExcedenteTitulo: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.danger,
      flex: 1,
    },
    alertaExcedenteSub: {
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 10,
      fontVariant: ['tabular-nums'],
    },
    alertaExcedenteBotonesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    btnAjustarCobro: {
      backgroundColor: colors.isDark ? '#B91C1C' : colors.danger,
      minHeight: 44,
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
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.danger,
      minHeight: 44,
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
      color: colors.danger,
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
      borderTopColor: colors.dangerBorder,
    },
    motivoExcedenteLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.danger,
      marginBottom: 6,
    },
    inputMotivoExcedente: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 4,
      paddingHorizontal: 10,
      minHeight: 44,
      fontSize: 12.5,
      color: colors.text,
    },
    inputLabelPin: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.text,
      marginBottom: 6,
    },
    inputPin: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 4,
      paddingHorizontal: 12,
      minHeight: 48,
      fontSize: 16,
      letterSpacing: 4,
      color: colors.text,
    },
    toggleNegativaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 10,
      padding: 10,
      minHeight: 48,
      backgroundColor: colors.dangerLight,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 4,
    },
    checkboxNegativa: {
      width: 24,
      height: 24,
      borderWidth: 1.5,
      borderColor: colors.danger,
      borderRadius: 4,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 10,
      backgroundColor: colors.surface,
    },
    checkboxNegativaChecked: {
      backgroundColor: colors.isDark ? '#B91C1C' : colors.danger,
    },
    checkMark: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: 'bold',
    },
    toggleNegativaText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.danger,
      flex: 1,
    },
    inputLabelMotivo: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.danger,
      marginBottom: 6,
    },
    inputMotivoNegativa: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 4,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 13,
      color: colors.text,
      minHeight: 68,
      textAlignVertical: 'top',
    },
    fechaSugerenciaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 10,
    },
    fechaSugerenciaText: {
      fontSize: 11.5,
      color: colors.textMuted,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    alertaMoraBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      backgroundColor: colors.dangerLight,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 4,
      padding: 10,
      marginBottom: 10,
    },
    alertaMoraTexto: {
      flex: 1,
      fontSize: 12,
      fontWeight: '700',
      color: colors.danger,
      lineHeight: 17,
    },
    condicionBtnBloqueado: {
      opacity: 0.45,
    },
    sugerenciasMontoRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: 10,
    },
    sugerenciaChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
      backgroundColor: colors.primaryLight,
    },
    sugerenciaChipText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.primaryText,
      fontVariant: ['tabular-nums'],
    },
    creditoDecisionLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: 8,
    },
    creditoDecisionRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 10,
    },
    creditoDecisionBtn: {
      flex: 1,
      minHeight: 42,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
    },
    creditoDecisionAceptarActivo: {
      backgroundColor: '#15803D',
      borderColor: '#15803D',
    },
    creditoDecisionRechazarActivo: {
      backgroundColor: '#B91C1C',
      borderColor: '#B91C1C',
    },
    creditoDecisionBtnText: {
      fontSize: 12,
      fontWeight: '800',
    },
    quickPlanChipsRow: {
      flexDirection: 'row',
      gap: 4,
      marginTop: 4,
      marginBottom: 8,
    },
    quickPlanChip: {
      flex: 1,
      minHeight: 30,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickPlanChipActivo: {
      backgroundColor: colors.primaryLight,
      borderColor: colors.primaryDark,
    },
    quickPlanChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    quickPlanChipTextActivo: {
      color: colors.primaryText,
    },
    planPagosPreviewBox: {
      marginTop: 6,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 4,
      padding: 10,
    },
    planPagosHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 6,
    },
    planPagosTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.text,
      flex: 1,
    },
    planPagosRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 5,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    planPagosCuotaLabel: {
      fontSize: 12,
      color: colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    planPagosCuotaMonto: {
      fontSize: 12.5,
      fontWeight: '800',
      color: colors.primaryText,
      fontVariant: ['tabular-nums'],
    },
    biometriaConfirmBox: {
      marginTop: 12,
      padding: 10,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
      backgroundColor: colors.primaryLight,
      gap: 8,
    },
    biometriaHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    biometriaStatusText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '700',
      lineHeight: 17,
    },
    btnVerificarBio: {
      minHeight: 42,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.primaryDark,
      backgroundColor: colors.surface,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    btnVerificarBioText: {
      fontSize: 12.5,
      fontWeight: '800',
      color: colors.primaryText,
    },
  });
};

export default RegistrarEntregaScreen;
