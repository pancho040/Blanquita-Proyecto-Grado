// Blanquita-Mobile/src/utils/calculoCantidadEsperada.js
// Regla canónica para determinar la cantidad esperada de un producto en la parada:
// a) Cantidad configurada del cliente en BD (pedido o items programados)
// b) Si no hay configurada, última cantidad entregada a ese cliente para ese producto
// c) Si tampoco hay, mostrar "Sin pedido previo" y cantidad 0. El stock del camión solo es tope.

export function resolverCantidadEsperada(prod, parada, pedido) {
  if (!prod) {
    return {
      cantidadEsperada: 0,
      fuente: 'SIN_PEDIDO',
      etiqueta: 'Sin pedido previo',
    };
  }
  const presId = Number(prod.presentacion_id ?? prod.IdPresentacion ?? prod.id ?? 0);

  // Regla a): Cantidad configurada del cliente en BD
  // 1. En pedido?.items o parada?.PedidosPendientes
  const pedidoItems = pedido?.items || parada?.PedidosPendientes || [];
  const pedidoItem = pedidoItems.find(
    (it) => Number(it.presentacion_id ?? it.IdPresentacion ?? it.id ?? 0) === presId
  );
  if (pedidoItem) {
    const cantConfig = Number(
      pedidoItem.cantidad_configurada ??
      pedidoItem.cantidad_programada ??
      pedidoItem.cantidad ??
      pedidoItem.Cantidad ??
      0
    );
    if (cantConfig > 0) {
      return {
        cantidadEsperada: cantConfig,
        fuente: 'CONFIGURADA',
        etiqueta: `${cantConfig} paq.`,
      };
    }
  }

  // 2. En items_programados o cliente?.items_habituales
  const progItems =
    parada?.items_programados ||
    parada?.cliente?.items_habituales ||
    parada?.cliente?.items_programados ||
    [];
  const progItem = progItems.find(
    (it) => Number(it.presentacion_id ?? it.IdPresentacion ?? it.id ?? 0) === presId
  );
  if (progItem) {
    const cantProg = Number(progItem.cantidad ?? progItem.Cantidad ?? 0);
    if (cantProg > 0) {
      return {
        cantidadEsperada: cantProg,
        fuente: 'CONFIGURADA',
        etiqueta: `${cantProg} paq.`,
      };
    }
  }

  // Regla b): Si no hay, última cantidad entregada a ese cliente para ese producto
  const ultimaEntrega =
    prod.ultima_cantidad_entregada ??
    prod.ultimaEntrega ??
    pedidoItem?.ultima_cantidad_entregada ??
    parada?.cliente?.ultima_entrega_items?.find?.((it) => Number(it.presentacion_id ?? it.id ?? 0) === presId)?.cantidad ??
    parada?.cliente?.historial_entregas?.find?.((it) => Number(it.presentacion_id ?? it.id ?? 0) === presId)?.cantidad ??
    parada?.ultima_cantidad_entregada;

  if (ultimaEntrega !== undefined && ultimaEntrega !== null && Number(ultimaEntrega) > 0) {
    const cantUlt = Number(ultimaEntrega);
    return {
      cantidadEsperada: cantUlt,
      fuente: 'ULTIMA_ENTREGA',
      etiqueta: `${cantUlt} paq. (última entrega)`,
    };
  }

  // Regla c): Si tampoco hay, mostrar "Sin pedido previo" y cantidad 0. El stock del camión solo es tope.
  return {
    cantidadEsperada: 0,
    fuente: 'SIN_PEDIDO',
    etiqueta: 'Sin pedido previo',
  };
}

// CommonJS export fallback para compatibilidad con Node runner
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { resolverCantidadEsperada };
}
