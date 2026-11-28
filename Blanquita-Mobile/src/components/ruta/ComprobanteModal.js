import React from "react";
import { View, Text, StyleSheet, ScrollView, Share } from "react-native";
import { CheckCircle2, Share2, MapPin } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { ModalShell } from "../common/ModalShell";
import { Button } from "../common/Button";

export const ComprobanteModal = ({ visible, onClose, comprobante }) => {
  const colors = useThemeColors();
  if (!comprobante) return null;

  const resolverPrecio = (p) => {
    return Number(p.precio_unitario ?? p.PrecioUnitario ?? p.precioUnitario ?? p.precio ?? 0);
  };
  const resolverNombre = (p) => {
    return p.producto_nombre ?? p.NombreProducto ?? p.Nombre ?? p.nombre ?? "Producto";
  };
  const resolverCantidad = (p) => {
    return Number(p.cantidad ?? p.Cantidad ?? p.cantidad_entregada ?? 0);
  };
  const resolverUnidad = (p) => {
    return p.unidad || p.unidad_medida || "paq.";
  };

  const calcularTotalImporte = () => {
    if (
      comprobante.montoTotal !== undefined &&
      comprobante.montoTotal !== null &&
      Number(comprobante.montoTotal) > 0
    ) {
      return Number(comprobante.montoTotal);
    }
    return (comprobante.productos || []).reduce((sum, p) => {
      const cant = resolverCantidad(p);
      const precio = resolverPrecio(p);
      return sum + cant * precio;
    }, 0);
  };

  const resolverTotalPaquetes = () => {
    return (
      comprobante.totalPaquetes ??
      comprobante.totalUnidades ??
      comprobante.fardosTotales ??
      (comprobante.productos || []).reduce((sum, p) => sum + resolverCantidad(p), 0)
    );
  };

  const compartirNota = async () => {
    try {
      const productosTexto = (comprobante.productos || [])
        .map((p) => {
          const nom = resolverNombre(p);
          const cant = resolverCantidad(p);
          const precio = resolverPrecio(p);
          const subtotal = cant * precio;
          const unidad = resolverUnidad(p);
          return `• ${nom}: ${cant} ${unidad} x Bs. ${precio.toFixed(2)} = Bs. ${subtotal.toFixed(2)}`;
        })
        .join("\n");

      const totalPaquetes = resolverTotalPaquetes();
      const totalImporte = calcularTotalImporte();

      const mensaje =
        `*PAPELERA BLANQUITA - NOTA DE ENTREGA*\n` +
        `Comprobante: *${comprobante.numeroNota}*\n` +
        `Fecha: ${new Date(comprobante.fechaHoraEntrega || Date.now()).toLocaleString()}\n` +
        `Cliente: ${comprobante.cliente || "Cliente"}\n` +
        `Punto: ${comprobante.puntoVenta || "Punto de Venta"}\n\n` +
        `*Detalle de Entrega:*\n${productosTexto}\n\n` +
        `*Total Paquetes:* ${totalPaquetes}\n` +
        `*Total Importe:* Bs. ${totalImporte.toFixed(2)}\n\n` +
        `GPS Certificado: ${comprobante.gps?.latitud}, ${comprobante.gps?.longitud}\n` +
        `_Emitido desde Blanquita Choferes App_`;

      await Share.share({ message: mensaje });
    } catch (e) {
      console.error("Error compartiendo nota:", e);
    }
  };

  return (
    <ModalShell
      visible={visible}
      onClose={onClose}
      title="Comprobante de Entrega"
      subtitle="PAPELERA BLANQUITA S.R.L."
      icon={CheckCircle2}
      iconColor={colors.success}
      keyboardAvoiding={false}
      footer={
        <View style={styles.footerBtns}>
          <Button
            title="Compartir Comprobante"
            icon={Share2}
            onPress={compartirNota}
            variant="primary"
            style={{ flex: 1, marginRight: 8 }}
          />
          <Button
            title="Cerrar"
            onPress={onClose}
            variant="outline"
            style={{ minWidth: 96 }}
          />
        </View>
      }
    >
      <ScrollView
        style={styles.scrollContent}
        contentContainerStyle={styles.scrollInner}
        showsVerticalScrollIndicator={false}
      >
        {/* Número y Fecha */}
        <View
          style={[
            styles.infoFila,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.infoCol}>
            <Text style={[styles.infoEtiqueta, { color: colors.textMuted }]}>Nº NOTA</Text>
            <Text style={[styles.infoValorHighlight, { color: colors.primaryText }]}>
              {comprobante.numeroNota}
            </Text>
          </View>
          <View style={styles.infoCol}>
            <Text style={[styles.infoEtiqueta, { color: colors.textMuted }]}>FECHA Y HORA</Text>
            <Text style={[styles.infoValor, { color: colors.textSecondary }]}>
              {new Date(comprobante.fechaHoraEntrega || Date.now()).toLocaleDateString()}{" "}
              {new Date(comprobante.fechaHoraEntrega || Date.now()).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </Text>
          </View>
        </View>

        {/* Datos del Cliente */}
        <View style={[styles.seccionCliente, { borderBottomColor: colors.border }]}>
          <Text style={[styles.seccionTitulo, { color: colors.textMuted }]}>
            CLIENTE RECEPTOR
          </Text>
          <Text style={[styles.clienteNombre, { color: colors.text }]}>
            {comprobante.cliente || "Cliente"}
          </Text>
          <Text style={[styles.puntoNombre, { color: colors.textSecondary }]}>
            {comprobante.puntoVenta || "Punto de Venta"}
          </Text>
          {comprobante.direccion ? (
            <Text style={[styles.clienteDireccion, { color: colors.textMuted }]}>
              Dir: {comprobante.direccion}
            </Text>
          ) : null}
        </View>

        {/* Detalle de Productos */}
        <View style={styles.seccionProductos}>
          <Text style={[styles.seccionTitulo, { color: colors.textMuted }]}>
            PRODUCTOS ENTREGADOS
          </Text>
          {(comprobante.productos || []).map((item, idx) => {
            const nom = resolverNombre(item);
            const cant = resolverCantidad(item);
            const precio = resolverPrecio(item);
            const subtotal = cant * precio;
            const unidad = resolverUnidad(item);
            return (
              <View
                key={idx}
                style={[styles.productoFila, { borderBottomColor: colors.border }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.prodNombre, { color: colors.text }]}>{nom}</Text>
                  <Text style={[styles.prodDetalle, { color: colors.textMuted }]}>
                    {cant} {unidad} x Bs. {precio.toFixed(2)}
                  </Text>
                </View>
                <Text style={[styles.prodSubtotal, { color: colors.text }]}>
                  Bs. {subtotal.toFixed(2)}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Totales */}
        <View
          style={[
            styles.totalBox,
            {
              backgroundColor: colors.successLight,
              borderColor: colors.successBorder,
            },
          ]}
        >
          <View style={styles.totalRow}>
            <Text style={[styles.totalLabel, { color: colors.success }]}>Total Paquetes:</Text>
            <Text style={[styles.totalValor, { color: colors.success }]}>
              {resolverTotalPaquetes()} paq.
            </Text>
          </View>
          <View style={[styles.totalRow, { marginTop: 4 }]}>
            <Text style={[styles.totalImporteLabel, { color: colors.success }]}>
              Importe Total:
            </Text>
            <Text style={[styles.totalImporteValor, { color: colors.success }]}>
              Bs. {calcularTotalImporte().toFixed(2)}
            </Text>
          </View>
        </View>

        {/* Coordenadas GPS */}
        {comprobante.gps && (
          <View
            style={[
              styles.gpsCertificado,
              {
                backgroundColor: colors.infoLight,
                borderColor: colors.infoBorder,
              },
            ]}
          >
            <MapPin size={13} color={colors.info} style={{ marginRight: 5 }} />
            <Text style={[styles.gpsTexto, { color: colors.info }]}>
              GPS: Lat {comprobante.gps.latitud}, Lng {comprobante.gps.longitud} (Precisión:{" "}
              {comprobante.gps.precision || 5}m)
            </Text>
          </View>
        )}

        {comprobante.recibidoPor ? (
          <Text style={[styles.recibidoTexto, { color: colors.textSecondary }]}>
            Recibido por:{" "}
            <Text style={{ fontWeight: "700", color: colors.text }}>
              {comprobante.recibidoPor}
            </Text>
          </Text>
        ) : null}
      </ScrollView>
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    maxHeight: 420,
  },
  scrollInner: {
    padding: 16,
  },
  infoFila: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 10,
    borderRadius: 4,
    borderWidth: 1,
    marginBottom: 12,
  },
  infoCol: {
    flex: 1,
  },
  infoEtiqueta: {
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  infoValorHighlight: {
    fontSize: 14,
    fontWeight: "800",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  infoValor: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  seccionCliente: {
    borderBottomWidth: 1,
    paddingBottom: 10,
    marginBottom: 10,
  },
  seccionTitulo: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  clienteNombre: {
    fontSize: 14,
    fontWeight: "700",
  },
  puntoNombre: {
    fontSize: 12,
    fontWeight: "600",
  },
  clienteDireccion: {
    fontSize: 11,
    marginTop: 2,
  },
  seccionProductos: {
    marginBottom: 12,
  },
  productoFila: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  prodNombre: {
    fontSize: 13,
    fontWeight: "700",
  },
  prodDetalle: {
    fontSize: 11,
    marginTop: 1,
    fontVariant: ["tabular-nums"],
  },
  prodSubtotal: {
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  totalBox: {
    borderWidth: 1,
    padding: 12,
    borderRadius: 4,
    marginBottom: 10,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  totalLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  totalValor: {
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  totalImporteLabel: {
    fontSize: 14,
    fontWeight: "800",
  },
  totalImporteValor: {
    fontSize: 17,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  gpsCertificado: {
    flexDirection: "row",
    alignItems: "center",
    padding: 8,
    borderRadius: 4,
    borderWidth: 1,
    marginBottom: 10,
  },
  gpsTexto: {
    fontSize: 10.5,
    fontWeight: "600",
    flex: 1,
    fontVariant: ["tabular-nums"],
  },
  recibidoTexto: {
    fontSize: 11.5,
    textAlign: "center",
    marginTop: 4,
  },
  footerBtns: {
    flexDirection: "row",
    alignItems: "center",
  },
});

export default ComprobanteModal;
