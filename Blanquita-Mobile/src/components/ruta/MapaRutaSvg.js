import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  PixelRatio,
  Linking,
  Platform,
  Image,
  Animated,
  PanResponder,
} from 'react-native';
import Svg, {
  Circle,
  Polyline,
  Text as SvgText,
  G,
} from 'react-native-svg';
import {
  Navigation,
  ChevronRight,
  Plus,
  Minus,
  Crosshair,
  AlertTriangle,
  Wallet,
} from 'lucide-react-native';
import { useThemeColors } from '../../context/ThemeContext';

const { width: WINDOW_WIDTH, height: WINDOW_HEIGHT } = Dimensions.get('window');
const MAX_SVG_PAD = 240;
// Android RecordingCanvas lanza RuntimeException si un bitmap supera ~100 MB (ARGB_8888 = 4 bytes/px).
// Limitamos el lienzo SVG a <= 24 MB físicos para evitar crashes en pantallas 2.75x-4x.
const MAX_SVG_BITMAP_BYTES = 24 * 1024 * 1024;
const OSRM_TIMEOUT_MS = 3500;
const osrmRouteCache = new Map();

export function calcularSvgPadSeguro(width, height, pixelRatio = 2) {
  const w = Math.max(1, Number(width) || WINDOW_WIDTH || 375);
  const h = Math.max(1, Number(height) || 400);
  const ratio = Math.max(1, Number(pixelRatio) || 1);
  const maxAreaDp = MAX_SVG_BITMAP_BYTES / (4 * ratio * ratio);

  if (w * h >= maxAreaDp) {
    return 0;
  }

  // Resolver (w + 2p)(h + 2p) <= maxAreaDp  =>  4p^2 + 2(w+h)p + (wh - maxAreaDp) <= 0
  const b = w + h;
  const c = w * h - maxAreaDp;
  const disc = b * b - 4 * c;
  if (disc <= 0) return 0;

  const padMax = Math.floor((-b + Math.sqrt(disc)) / 4);
  return Math.max(0, Math.min(MAX_SVG_PAD, padMax));
}

function latLngToGlobalPixel(lat, lng, zoomLevel) {
  const n = Math.pow(2, zoomLevel);
  const x = ((lng + 180.0) / 360.0) * n * 256.0;
  const latRad = (lat * Math.PI) / 180.0;
  const y =
    ((1.0 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2.0) * n * 256.0;
  return { x, y };
}

function obtenerCoordenadasParada(p) {
  const lat = Number(p?.cliente?.latitud ?? p?.Latitud ?? p?.latitud);
  const lng = Number(p?.cliente?.longitud ?? p?.Longitud ?? p?.longitud);
  return {
    lat: Number.isFinite(lat) && lat !== 0 ? lat : -19.0483,
    lng: Number.isFinite(lng) && lng !== 0 ? lng : -65.2598,
  };
}

export function resolverInfoVisitaParada(parada) {
  if (!parada) {
    return {
      tipoVisitaLabel: 'Venta',
      tipoVisitaCodigo: 'VENTA',
      saldoCxc: 0,
      cuotasPendientes: 0,
      bloqueadoMora: false,
      diasMora: 0,
    };
  }

  const saldoCxc = Number(
    parada.saldo_pendiente_cxc ??
      parada.cliente?.saldo_pendiente_cxc ??
      parada.cliente?.saldo_pendiente ??
      parada.SaldoDeudor ??
      0
  );
  const rawCuotas =
    parada.cuotas_pendientes ??
    parada.cliente?.cuotas_pendientes ??
    0;
  const cuotasPendientes = Array.isArray(rawCuotas)
    ? rawCuotas.length
    : Number(rawCuotas || 0);
  const diasMora = Number(
    parada.max_dias_mora ??
      parada.dias_mora ??
      parada.cliente?.max_dias_mora ??
      parada.cliente?.dias_mora ??
      0
  );
  const bloqueadoMora = Boolean(
    parada.bloqueado_mora ||
      parada.cliente?.bloqueado_mora ||
      diasMora > 30
  );

  const items =
    (Array.isArray(parada?.pedido?.items) && parada.pedido.items.length > 0
      ? parada.pedido.items
      : null) ||
    (Array.isArray(parada?.productos_programados) && parada.productos_programados.length > 0
      ? parada.productos_programados
      : null) ||
    (Array.isArray(parada?.items) && parada.items.length > 0 ? parada.items : null) ||
    (Array.isArray(parada?.PedidosPendientes) && parada.PedidosPendientes.length > 0
      ? parada.PedidosPendientes
      : null) ||
    [];
  const totalPaquetes = items.reduce(
    (sum, it) => sum + Number(it.cantidad ?? it.Cantidad ?? 0),
    0
  );
  const montoItemsEstimado = items.reduce(
    (sum, it) =>
      sum +
      Number(
        it.subtotal ??
          it.Subtotal ??
          Number(it.cantidad ?? it.Cantidad ?? 0) *
            Number(it.precio_unitario ?? it.PrecioUnitario ?? it.precio ?? 0)
      ),
    0
  );
  const montoPedidoDirecto = Number(
    parada?.pedido?.monto_total ?? parada?.MontoPedido ?? parada?.monto_total ?? 0
  );
  const montoPedido = montoPedidoDirecto > 0 ? montoPedidoDirecto : montoItemsEstimado;
  const tieneVenta = totalPaquetes > 0 || montoPedido > 0;
  const tieneCobroCxc = saldoCxc > 0.01 || cuotasPendientes > 0;

  const rawTipo = String(
    parada.tipo_operacion_sugerida ||
      parada.tipo_visita_sugerido ||
      parada.tipo_visita ||
      parada.TipoVisita ||
      ''
  )
    .trim()
    .toUpperCase();

  let tipoVisitaCodigo = 'VENTA';
  let tipoVisitaLabel = 'Entrega';

  if (tieneVenta && tieneCobroCxc) {
    tipoVisitaCodigo = 'VENTA_Y_COBRO';
    tipoVisitaLabel = 'Entrega y Cobro';
  } else if (rawTipo === 'VENTA_Y_COBRO' || rawTipo === 'ENTREGA_Y_COBRO' || rawTipo === 'VENTA Y COBRO') {
    tipoVisitaCodigo = 'VENTA_Y_COBRO';
    tipoVisitaLabel = 'Entrega y Cobro';
  } else if (rawTipo === 'SOLO_COBRO' || rawTipo === 'COBRO' || rawTipo === 'SOLO COBRO') {
    tipoVisitaCodigo = 'SOLO_COBRO';
    tipoVisitaLabel = 'Solo Cobro';
  } else if (rawTipo === 'VENTA' || rawTipo === 'SOLO_VENTA' || rawTipo === 'ENTREGA') {
    tipoVisitaCodigo = 'VENTA';
    tipoVisitaLabel = 'Entrega';
  } else if (tieneCobroCxc && !tieneVenta) {
    tipoVisitaCodigo = 'SOLO_COBRO';
    tipoVisitaLabel = 'Solo Cobro';
  }

  return {
    tipoVisitaLabel,
    tipoVisitaCodigo,
    saldoCxc,
    cuotasPendientes,
    bloqueadoMora,
    diasMora,
    totalPaquetes,
    montoPedido,
  };
}

export function obtenerColoresTipoVisita(infoVisita, esEntregado = false) {
  if (esEntregado) {
    return {
      pin: '#15803D',
      pillBg: '#15803D',
      pillBorder: '#166534',
      pillText: '#FFFFFF',
      cardBorder: '#16A34A',
      montoColor: '#15803D',
      ctaBg: '#15803D',
    };
  }
  if (infoVisita?.bloqueadoMora) {
    return {
      pin: '#DC2626',
      pillBg: '#DC2626',
      pillBorder: '#B91C1C',
      pillText: '#FFFFFF',
      cardBorder: '#DC2626',
      montoColor: '#DC2626',
      ctaBg: '#B91C1C',
    };
  }
  if (infoVisita?.tipoVisitaCodigo === 'SOLO_COBRO') {
    return {
      pin: '#D97706',
      pillBg: '#D97706',
      pillBorder: '#B45309',
      pillText: '#FFFFFF',
      cardBorder: '#F59E0B',
      montoColor: '#B45309',
      ctaBg: '#D97706',
    };
  }
  if (infoVisita?.tipoVisitaCodigo === 'VENTA_Y_COBRO') {
    return {
      pin: '#7C3AED',
      pillBg: '#7C3AED',
      pillBorder: '#6D28D9',
      pillText: '#FFFFFF',
      cardBorder: '#8B5CF6',
      montoColor: '#6D28D9',
      ctaBg: '#7C3AED',
    };
  }
  return {
    pin: '#0284C7',
    pillBg: '#0284C7',
    pillBorder: '#0369A1',
    pillText: '#FFFFFF',
    cardBorder: '#0284C7',
    montoColor: '#0369A1',
    ctaBg: '#0F172A',
  };
}

function dividirRutaOsrmEnTramos(osrmCoords, paradasOrdenadas) {
  if (!Array.isArray(paradasOrdenadas) || paradasOrdenadas.length < 2) {
    return [];
  }

  const coordsParadas = paradasOrdenadas.map((p) => {
    const { lat, lng } = obtenerCoordenadasParada(p);
    return [lng, lat];
  });

  if (!Array.isArray(osrmCoords) || osrmCoords.length < 2) {
    return coordsParadas.slice(0, -1).map((origen, i) => ({
      origenIndex: i,
      destinoIndex: i + 1,
      coordinates: [origen, coordsParadas[i + 1]],
      esFallbackRecto: true,
    }));
  }

  // Encontrar de forma monótona el índice más cercano en la geometría OSRM para cada parada
  const indicesAncla = [0];
  let cursor = 0;
  for (let i = 1; i < coordsParadas.length - 1; i++) {
    const [pLng, pLat] = coordsParadas[i];
    let mejorIdx = cursor;
    let mejorDist = Number.POSITIVE_INFINITY;
    for (let j = cursor; j < osrmCoords.length; j++) {
      const [cLng, cLat] = osrmCoords[j];
      const d = (cLng - pLng) * (cLng - pLng) + (cLat - pLat) * (cLat - pLat);
      if (d < mejorDist) {
        mejorDist = d;
        mejorIdx = j;
      }
    }
    indicesAncla.push(mejorIdx);
    cursor = mejorIdx;
  }
  indicesAncla.push(osrmCoords.length - 1);

  return coordsParadas.slice(0, -1).map((origen, i) => {
    const startIdx = indicesAncla[i];
    const endIdx = indicesAncla[i + 1];
    const slice = osrmCoords.slice(startIdx, Math.max(startIdx + 1, endIdx + 1));
    const segCoords =
      slice.length >= 2
        ? [origen, ...slice, coordsParadas[i + 1]]
        : [origen, coordsParadas[i + 1]];
    return {
      origenIndex: i,
      destinoIndex: i + 1,
      coordinates: segCoords,
      esFallbackRecto: false,
    };
  });
}

const MapTile = React.memo(({ tile }) => {
  const [useFallback, setUseFallback] = useState(false);
  const primaryUrl = `https://a.tile.openstreetmap.fr/hot/${tile.zoom}/${tile.tx}/${tile.ty}.png`;
  const fallbackUrl = `https://tile.openstreetmap.org/${tile.zoom}/${tile.tx}/${tile.ty}.png`;

  return (
    <Image
      source={{
        uri: useFallback ? fallbackUrl : primaryUrl,
        headers: { 'User-Agent': 'BlanquitaMobileApp/2.0' },
      }}
      onError={() => setUseFallback(true)}
      style={[
        styles.tileImage,
        {
          left: tile.left,
          top: tile.top,
        },
      ]}
      fadeDuration={80}
    />
  );
});

export const MapaRutaSvg = ({
  paradas = [],
  onSeleccionarParada,
  onIrADetalle,
}) => {
  const colors = useThemeColors();
  const [zoom, setZoom] = useState(15);
  const [paradaSeleccionadaId, setParadaSeleccionadaId] = useState(null);
  const [osrmCoords, setOsrmCoords] = useState(null);
  const [layoutDims, setLayoutDims] = useState({
    width: WINDOW_WIDTH,
    height: Math.max(380, WINDOW_HEIGHT - 310),
  });

  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const pinchScale = useRef(new Animated.Value(1)).current;
  const panOffsetRef = useRef({ x: 0, y: 0 });
  const pendingOffsetRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pinchStateRef = useRef({
    active: false,
    initialDist: 0,
    currentScale: 1,
  });
  const [panBase, setPanBase] = useState({ x: 0, y: 0 });

  // Reiniciar la transformación animada en el MISMO frame en que React commitea panBase o zoom
  // para evitar saltos/doble movimiento al soltar el dedo.
  useLayoutEffect(() => {
    if (typeof pan.setOffset === 'function') {
      pan.setOffset({ x: 0, y: 0 });
    }
    pan.setValue({ x: 0, y: 0 });
    pinchScale.setValue(1);
    pendingOffsetRef.current = { x: 0, y: 0 };
  }, [panBase, zoom, pan, pinchScale]);

  const paradasOrdenadas = useMemo(() => {
    if (!Array.isArray(paradas) || paradas.length === 0) return [];
    return [...paradas].sort((a, b) => {
      const ordA = Number(a?.secuencia ?? a?.OrdenVisita ?? a?.orden ?? 9999);
      const ordB = Number(b?.secuencia ?? b?.OrdenVisita ?? b?.orden ?? 9999);
      return ordA - ordB;
    });
  }, [paradas]);

  const claveRuta = useMemo(() => {
    if (paradasOrdenadas.length < 2) return '';
    return paradasOrdenadas
      .map((p) => {
        const { lat, lng } = obtenerCoordenadasParada(p);
        return `${lng.toFixed(5)},${lat.toFixed(5)}`;
      })
      .join(';');
  }, [paradasOrdenadas]);

  useEffect(() => {
    if (!claveRuta || paradasOrdenadas.length < 2) {
      setOsrmCoords(null);
      return;
    }

    if (osrmRouteCache.has(claveRuta)) {
      setOsrmCoords(osrmRouteCache.get(claveRuta));
      return;
    }

    if (typeof fetch !== 'function') {
      setOsrmCoords(null);
      return;
    }

    let cancelado = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = setTimeout(() => {
      if (controller) controller.abort();
    }, OSRM_TIMEOUT_MS);

    const url = `https://router.project-osrm.org/route/v1/driving/${claveRuta}?overview=full&geometries=geojson`;

    fetch(url, controller ? { signal: controller.signal } : undefined)
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (cancelado) return;
        const coords = data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          osrmRouteCache.set(claveRuta, coords);
          setOsrmCoords(coords);
        } else {
          setOsrmCoords(null);
        }
      })
      .catch(() => {
        if (!cancelado) {
          setOsrmCoords(null);
        }
      })
      .finally(() => {
        clearTimeout(timeoutId);
      });

    return () => {
      cancelado = true;
      clearTimeout(timeoutId);
      if (controller) {
        try {
          controller.abort();
        } catch (_e) {}
      }
    };
  }, [claveRuta, paradasOrdenadas.length]);

  const indexDestinoActivo = useMemo(() => {
    if (!paradasOrdenadas || paradasOrdenadas.length === 0) return 0;
    const idx = paradasOrdenadas.findIndex((p) => {
      const st = (p.Estado || p.estado || '').toUpperCase();
      return st !== 'ENTREGADO' && st !== 'ENTREGADA';
    });
    return idx === -1 ? paradasOrdenadas.length - 1 : idx;
  }, [paradasOrdenadas]);

  useEffect(() => {
    if (paradasOrdenadas.length > 0) {
      const activa = paradasOrdenadas[indexDestinoActivo] || paradasOrdenadas[0];
      setParadaSeleccionadaId(activa.id || activa.IdPuntoVenta);
    }
  }, [paradasOrdenadas, indexDestinoActivo]);

  const panResponder = useMemo(() => {
    const getTouchDistance = (touches) => {
      if (!touches || touches.length < 2) return 0;
      const dx = touches[0].pageX - touches[1].pageX;
      const dy = touches[0].pageY - touches[1].pageY;
      return Math.hypot(dx, dy);
    };

    const finalizarGesto = (gs) => {
      if (pinchStateRef.current.active) {
        const finalScale = pinchStateRef.current.currentScale || 1;
        pinchStateRef.current = { active: false, initialDist: 0, currentScale: 1 };

        const deltaZoom = Math.round(Math.log2(Math.max(0.25, finalScale)));
        const currentZoom = zoomRef.current;
        const nextZoom = Math.max(12, Math.min(18, currentZoom + deltaZoom));

        if (nextZoom !== currentZoom) {
          const factor = Math.pow(2, nextZoom - currentZoom);
          const scaledOffset = {
            x: panOffsetRef.current.x * factor,
            y: panOffsetRef.current.y * factor,
          };
          panOffsetRef.current = scaledOffset;
          setPanBase(scaledOffset);
          setZoom(nextZoom);
        } else {
          Animated.spring(pinchScale, {
            toValue: 1,
            friction: 7,
            tension: 80,
            useNativeDriver: true,
          }).start();
        }
        return;
      }

      const dx = Number(gs?.dx || 0);
      const dy = Number(gs?.dy || 0);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

      const nextOffset = {
        x: panOffsetRef.current.x + dx,
        y: panOffsetRef.current.y + dy,
      };
      panOffsetRef.current = nextOffset;
      setPanBase(nextOffset);
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: (evt) => (evt.nativeEvent.touches?.length || 0) >= 2,
      onStartShouldSetPanResponderCapture: (evt) => (evt.nativeEvent.touches?.length || 0) >= 2,
      onMoveShouldSetPanResponder: (evt, gs) => {
        if ((evt.nativeEvent.touches?.length || 0) >= 2) return true;
        return Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4;
      },
      onMoveShouldSetPanResponderCapture: (evt, gs) => {
        if ((evt.nativeEvent.touches?.length || 0) >= 2) return true;
        return Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4;
      },
      onPanResponderGrant: (evt) => {
        const touches = evt.nativeEvent.touches || [];
        if (touches.length >= 2) {
          pinchStateRef.current = {
            active: true,
            initialDist: getTouchDistance(touches) || 1,
            currentScale: 1,
          };
        } else {
          pinchStateRef.current = { active: false, initialDist: 0, currentScale: 1 };
        }
      },
      onPanResponderMove: (evt, gs) => {
        const touches = evt.nativeEvent.touches || [];
        if (touches.length >= 2) {
          const dist = getTouchDistance(touches);
          if (!pinchStateRef.current.active || pinchStateRef.current.initialDist <= 0) {
            pinchStateRef.current = {
              active: true,
              initialDist: dist || 1,
              currentScale: 1,
            };
            return;
          }
          const rawScale = dist / pinchStateRef.current.initialDist;
          const clampedScale = Math.max(0.45, Math.min(2.6, rawScale));
          pinchStateRef.current.currentScale = clampedScale;
          pinchScale.setValue(clampedScale);
          return;
        }

        if (pinchStateRef.current.active) return;

        pendingOffsetRef.current = { x: gs.dx, y: gs.dy };
        pan.setValue({ x: gs.dx, y: gs.dy });
      },
      onPanResponderRelease: (_, gs) => finalizarGesto(gs),
      onPanResponderTerminate: (_, gs) => finalizarGesto(gs),
    });
  }, [pan, pinchScale]);

  const handleRecenter = () => {
    panOffsetRef.current = { x: 0, y: 0 };
    setPanBase({ x: 0, y: 0 });
  };

  const handleZoomIn = () => {
    setZoom((z) => {
      if (z >= 18) return z;
      const nextOffset = {
        x: panOffsetRef.current.x * 2,
        y: panOffsetRef.current.y * 2,
      };
      panOffsetRef.current = nextOffset;
      setPanBase(nextOffset);
      return z + 1;
    });
  };

  const handleZoomOut = () => {
    setZoom((z) => {
      if (z <= 12) return z;
      const nextOffset = {
        x: panOffsetRef.current.x / 2,
        y: panOffsetRef.current.y / 2,
      };
      panOffsetRef.current = nextOffset;
      setPanBase(nextOffset);
      return z - 1;
    });
  };

  const { tiles, paradasProyectadas, polilineasTramos } = useMemo(() => {
    const W = layoutDims.width;
    const H = layoutDims.height;

    if (!paradasOrdenadas || paradasOrdenadas.length === 0) {
      return { tiles: [], paradasProyectadas: [], polilineasTramos: [] };
    }

    const pixels = paradasOrdenadas.map((p) => {
      const { lat, lng } = obtenerCoordenadasParada(p);
      return latLngToGlobalPixel(lat, lng, zoom);
    });

    const centerX = pixels.reduce((acc, p) => acc + p.x, 0) / pixels.length - panBase.x;
    const centerY = pixels.reduce((acc, p) => acc + p.y, 0) / pixels.length - panBase.y;

    const proyectar = (lat, lng) => {
      const { x, y } = latLngToGlobalPixel(lat, lng, zoom);
      return {
        screenX: x - centerX + W / 2,
        screenY: y - centerY + H / 2,
      };
    };

    const proyectadas = paradasOrdenadas.map((p, idx) => {
      const { lat, lng } = obtenerCoordenadasParada(p);
      const { screenX, screenY } = proyectar(lat, lng);

      const st = (p.Estado || p.estado || '').toUpperCase();
      const esEntregado = st === 'ENTREGADO' || st === 'ENTREGADA';
      const esDestinoActivo = idx === indexDestinoActivo;
      const infoVisita = resolverInfoVisitaParada(p);

      return {
        ...p,
        screenX,
        screenY,
        esDestinoActivo,
        esEntregado,
        infoVisita,
      };
    });

    const centerTileX = Math.floor(centerX / 256.0);
    const centerTileY = Math.floor(centerY / 256.0);
    const minTileX = centerTileX - 3;
    const maxTileX = centerTileX + 3;
    const minTileY = centerTileY - 3;
    const maxTileY = centerTileY + 3;

    const tilesVisibles = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        const tileLeft = tx * 256.0 - centerX + W / 2;
        const tileTop = ty * 256.0 - centerY + H / 2;

        tilesVisibles.push({
          key: `${zoom}-${tx}-${ty}`,
          zoom,
          tx,
          ty,
          left: tileLeft,
          top: tileTop,
        });
      }
    }

    const tramosViales = dividirRutaOsrmEnTramos(osrmCoords, paradasOrdenadas);

    const tramosParsed = tramosViales.map((tramo) => {
      const pointsStr = (tramo.coordinates || [])
        .map(([lng, lat]) => {
          const { screenX, screenY } = proyectar(lat, lng);
          return `${screenX.toFixed(1)},${screenY.toFixed(1)}`;
        })
        .join(' ');

      const esTramoActivo = tramo.destinoIndex === indexDestinoActivo;
      const esTramoCompletado = tramo.destinoIndex < indexDestinoActivo;

      return {
        ...tramo,
        pointsStr,
        esTramoActivo,
        esTramoCompletado,
      };
    });

    return {
      tiles: tilesVisibles,
      paradasProyectadas: proyectadas,
      polilineasTramos: tramosParsed,
    };
  }, [paradasOrdenadas, osrmCoords, indexDestinoActivo, zoom, layoutDims, panBase]);

  const paradaActiva = useMemo(() => {
    return (
      paradasProyectadas.find(
        (p) => (p.id || p.IdPuntoVenta) === paradaSeleccionadaId
      ) ||
      paradasProyectadas[indexDestinoActivo] ||
      paradasProyectadas[0] ||
      null
    );
  }, [paradasProyectadas, paradaSeleccionadaId, indexDestinoActivo]);

  const handleAbrirGoogleMaps = (parada) => {
    const lat = parada?.cliente?.latitud || parada?.Latitud;
    const lng = parada?.cliente?.longitud || parada?.Longitud;
    if (!lat || !lng) return;

    const url = Platform.select({
      ios: `maps:0,0?q=Entrega@${lat},${lng}`,
      android: `google.navigation:q=${lat},${lng}`,
      default: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
    });
    Linking.openURL(url).catch(() => {
      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);
    });
  };

  const calcularPaquetesTotales = (parada) => {
    return resolverInfoVisitaParada(parada).totalPaquetes || 0;
  };

  if (!paradasOrdenadas || paradasOrdenadas.length === 0) {
    return null;
  }

  const pixelRatio = typeof PixelRatio?.get === 'function' ? PixelRatio.get() : 2;
  const svgPad = calcularSvgPadSeguro(layoutDims.width, layoutDims.height, pixelRatio);
  const svgWidth = layoutDims.width + svgPad * 2;
  const svgHeight = layoutDims.height + svgPad * 2;
  const svgViewBox = `${-svgPad} ${-svgPad} ${svgWidth} ${svgHeight}`;

  return (
    <View
      style={[styles.container, { backgroundColor: colors.background }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setLayoutDims({ width, height });
        }
      }}
    >
      <View style={styles.mapTouchArea} {...panResponder.panHandlers}>
        <Animated.View
          style={[
            styles.animatedContainer,
            {
              transform: [
                { translateX: pan.x },
                { translateY: pan.y },
                { scale: pinchScale },
              ],
            },
          ]}
        >
          {tiles.map((t) => (
            <MapTile key={t.key} tile={t} />
          ))}

          <Svg
            width={svgWidth}
            height={svgHeight}
            viewBox={svgViewBox}
            style={[
              styles.svgAbsolute,
              {
                left: -svgPad,
                top: -svgPad,
              },
            ]}
          >
            {polilineasTramos.map((tramo, idx) => {
              if (!tramo.pointsStr) return null;

              if (tramo.esTramoActivo) {
                return (
                  <G key={`t-${idx}`}>
                    <Polyline
                      points={tramo.pointsStr}
                      fill="none"
                      stroke="rgba(28, 150, 197, 0.24)"
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <Polyline
                      points={tramo.pointsStr}
                      fill="none"
                      stroke="#1C96C5"
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </G>
                );
              } else if (tramo.esTramoCompletado) {
                return (
                  <Polyline
                    key={`t-${idx}`}
                    points={tramo.pointsStr}
                    fill="none"
                    stroke="#15803D"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity="0.88"
                  />
                );
              } else {
                return (
                  <Polyline
                    key={`t-${idx}`}
                    points={tramo.pointsStr}
                    fill="none"
                    stroke="#0E6E92"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={tramo.esFallbackRecto ? '6, 5' : '8, 5'}
                    strokeOpacity="0.82"
                  />
                );
              }
            })}

            {paradasProyectadas.map((p, idx) => {
              const pid = p.id || p.IdPuntoVenta || idx;
              const isDestino = p.esDestinoActivo;
              const isDelivered = p.esEntregado;
              const isSelected = pid === paradaSeleccionadaId;
              const bloqueado = Boolean(p.infoVisita?.bloqueadoMora);

              const radio = isDestino ? 21 : 16;
              const paletaPin = obtenerColoresTipoVisita(p.infoVisita, isDelivered);
              const bg = paletaPin.pin;

              return (
                <G
                  key={`m-${pid}`}
                  x={p.screenX}
                  y={p.screenY}
                  onPress={() => {
                    if (isSelected && onIrADetalle) {
                      onIrADetalle(p);
                      return;
                    }
                    setParadaSeleccionadaId(pid);
                    if (onSeleccionarParada) onSeleccionarParada(p);
                  }}
                >
                  {isDestino && (
                    <>
                      <Circle r="32" fill="rgba(28, 150, 197, 0.18)" />
                      <Circle
                        r="26"
                        fill="none"
                        stroke="#1C96C5"
                        strokeWidth="2"
                        strokeDasharray="4, 3"
                      />
                    </>
                  )}

                  {isSelected && !isDestino && (
                    <Circle
                      r={radio + 4}
                      fill="none"
                      stroke="#157A9E"
                      strokeWidth="2.5"
                    />
                  )}

                  <Circle
                    r={radio}
                    fill={bg}
                    stroke="#FFFFFF"
                    strokeWidth={isDestino ? 3 : 2}
                  />

                  <SvgText
                    x="0"
                    y={isDestino ? '5' : '4'}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize={isDestino ? '13' : '11'}
                    fontWeight="800"
                  >
                    {p.secuencia || p.OrdenVisita || idx + 1}
                  </SvgText>
                </G>
              );
            })}
          </Svg>
        </Animated.View>

        {/* Controles flotantes (>= 44x44pt) */}
        <View style={styles.floatingControls}>
          <TouchableOpacity
            style={[
              styles.iconButton,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
              },
            ]}
            onPress={handleRecenter}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Centrar mapa"
          >
            <Crosshair size={20} color={colors.text} />
          </TouchableOpacity>

          <View
            style={[
              styles.zoomContainer,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
              },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.zoomBtn,
                zoom >= 18 && { backgroundColor: colors.surfaceSubtle },
              ]}
              onPress={handleZoomIn}
              disabled={zoom >= 18}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Acercar mapa"
            >
              <Plus size={18} color={zoom >= 18 ? colors.textMuted : colors.text} />
            </TouchableOpacity>
            <View style={[styles.zoomDivider, { backgroundColor: colors.border }]} />
            <TouchableOpacity
              style={[
                styles.zoomBtn,
                zoom <= 12 && { backgroundColor: colors.surfaceSubtle },
              ]}
              onPress={handleZoomOut}
              disabled={zoom <= 12}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Alejar mapa"
            >
              <Minus size={18} color={zoom <= 12 ? colors.textMuted : colors.text} />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Tarjeta inferior compacta de parada activa */}
      {paradaActiva && (() => {
        const paletaActiva = obtenerColoresTipoVisita(paradaActiva.infoVisita, paradaActiva.esEntregado);
        const esSoloCobroActiva = paradaActiva.infoVisita?.tipoVisitaCodigo === 'SOLO_COBRO';
        const esVentaYCobroActiva = paradaActiva.infoVisita?.tipoVisitaCodigo === 'VENTA_Y_COBRO';
        const montoPedidoActiva = Number(
          paradaActiva.infoVisita?.montoPedido ||
            paradaActiva.pedido?.monto_total ||
            paradaActiva.MontoPedido ||
            0
        );
        const montoCobradoActiva = Number(
          paradaActiva.MontoCobrado || paradaActiva.monto_cobrado || 0
        );
        const saldoCxcActiva = Number(paradaActiva.infoVisita?.saldoCxc || 0);
        const montoPrincipalLabel = paradaActiva.esEntregado && montoCobradoActiva > 0
          ? `Cobrado Bs. ${montoCobradoActiva.toFixed(2)}`
          : esSoloCobroActiva
          ? `Cobrar Bs. ${saldoCxcActiva.toFixed(2)}`
          : `Bs. ${montoPedidoActiva.toFixed(2)}`;

        return (
        <View
          style={[
            styles.bottomCard,
            {
              backgroundColor: colors.surface,
              borderColor: paletaActiva.cardBorder,
              borderWidth: 1.5,
            },
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              if (onIrADetalle) onIrADetalle(paradaActiva);
            }}
            style={styles.cardHeaderRow}
          >
            <View
              style={[
                styles.ordenBadge,
                {
                  backgroundColor: paletaActiva.pillBg,
                  borderColor: paletaActiva.pillBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.ordenBadgeText,
                  { color: paletaActiva.pillText },
                ]}
              >
                #{paradaActiva.secuencia || paradaActiva.OrdenVisita || 1}
              </Text>
            </View>

            <View style={styles.cardHeaderInfo}>
              <View style={styles.titleAmountRow}>
                <Text style={[styles.clienteTitulo, { color: colors.text }]} numberOfLines={1}>
                  {paradaActiva.cliente?.nombre_comercial ||
                    paradaActiva.NombrePuntoVenta ||
                    paradaActiva.cliente?.razon_social ||
                    paradaActiva.NombreCliente}
                </Text>
                <Text
                  style={[
                    styles.resumenTotal,
                    { color: colors.isDark && esSoloCobroActiva ? '#FBBF24' : paletaActiva.montoColor },
                  ]}
                >
                  {montoPrincipalLabel}
                </Text>
              </View>
              <Text
                style={[styles.clienteDireccion, { color: colors.textMuted }]}
                numberOfLines={1}
              >
                {paradaActiva.cliente?.direccion || paradaActiva.Direccion || 'Sucre, Bolivia'}
                {calcularPaquetesTotales(paradaActiva) > 0
                  ? ` · ${calcularPaquetesTotales(paradaActiva)} paq.`
                  : ''}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Badges de tipo de visita, saldo CxC / cuotas y mora > 30 días */}
          <View style={styles.visitBadgesRow}>
            <View
              style={[
                styles.visitPill,
                {
                  backgroundColor: paletaActiva.pillBg,
                  borderColor: paletaActiva.pillBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.visitPillText,
                  { color: paletaActiva.pillText },
                ]}
              >
                {paradaActiva.infoVisita?.tipoVisitaLabel || 'Venta'}
              </Text>
            </View>

            {(saldoCxcActiva > 0 || paradaActiva.infoVisita?.cuotasPendientes > 0) && (
              <View
                style={[
                  styles.visitPill,
                  {
                    backgroundColor: colors.isDark ? '#451A03' : '#FEF3C7',
                    borderColor: '#F59E0B',
                  },
                ]}
              >
                <Wallet size={11} color={colors.isDark ? '#FCD34D' : '#92400E'} />
                <Text style={[styles.visitPillText, { color: colors.isDark ? '#FCD34D' : '#92400E' }]}>
                  {paradaActiva.infoVisita?.cuotasPendientes > 0
                    ? `${paradaActiva.infoVisita.cuotasPendientes} cuota(s) · `
                    : 'Deuda CxC: '}
                  Bs. {saldoCxcActiva.toFixed(2)}
                </Text>
              </View>
            )}

            {paradaActiva.infoVisita?.bloqueadoMora && (
              <View
                style={[
                  styles.visitPill,
                  { backgroundColor: '#DC2626', borderColor: '#B91C1C' },
                ]}
              >
                <AlertTriangle size={11} color="#FFFFFF" />
                <Text style={[styles.visitPillText, { color: '#FFFFFF' }]}>
                  Bloqueado mora &gt; 30d
                </Text>
              </View>
            )}
          </View>

          <View style={styles.botonesRow}>
            <TouchableOpacity
              style={[
                styles.btnNavegar,
                { backgroundColor: colors.isDark ? colors.primary : colors.primaryDark },
              ]}
              onPress={() => handleAbrirGoogleMaps(paradaActiva)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Abrir navegación GPS"
            >
              <Navigation size={15} color="#FFFFFF" />
              <Text style={styles.btnNavegarTexto}>GPS</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.btnEntregar,
                {
                  backgroundColor: paradaActiva.esEntregado
                    ? '#15803D'
                    : esSoloCobroActiva
                    ? '#D97706'
                    : esVentaYCobroActiva
                    ? '#7C3AED'
                    : colors.isDark
                    ? '#0E6E92'
                    : '#0F172A',
                },
              ]}
              onPress={() => {
                if (onIrADetalle) onIrADetalle(paradaActiva);
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={paradaActiva.esEntregado ? 'Ver detalle de entrega' : 'Entregar pedido'}
            >
              <Text style={styles.btnEntregarTexto}>
                {paradaActiva.esEntregado
                  ? 'Ver detalle'
                  : esSoloCobroActiva
                  ? 'Cobrar'
                  : esVentaYCobroActiva
                  ? 'Entregar y Cobrar'
                  : 'Entregar'}
              </Text>
              <ChevronRight size={15} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
        );
      })()}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  mapTouchArea: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  animatedContainer: {
    ...StyleSheet.absoluteFillObject,
  },
  tileImage: {
    position: 'absolute',
    width: 256,
    height: 256,
  },
  svgAbsolute: {
    position: 'absolute',
  },
  floatingControls: {
    position: 'absolute',
    right: 12,
    top: 12,
    gap: 8,
    alignItems: 'center',
    zIndex: 20,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomContainer: {
    borderRadius: 4,
    borderWidth: 1,
    overflow: 'hidden',
  },
  zoomBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    height: 1,
  },
  bottomCard: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    borderRadius: 4,
    padding: 10,
    borderWidth: 1,
    zIndex: 30,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  ordenBadge: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  ordenBadgeText: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  cardHeaderInfo: {
    flex: 1,
  },
  titleAmountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  clienteTitulo: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
  },
  clienteDireccion: {
    fontSize: 11.5,
    marginTop: 2,
  },
  resumenTotal: {
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  visitBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  visitPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
  },
  visitPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  botonesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  btnNavegar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 4,
    gap: 6,
  },
  btnNavegarTexto: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  btnEntregar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 4,
    gap: 4,
  },
  btnEntregarTexto: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
});

export default MapaRutaSvg;
