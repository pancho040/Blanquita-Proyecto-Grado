import {
  Home,
  Boxes,
  Factory,
  Database,
  ShelvingUnit,
  SquareStack,
  Container,
  CircleUserRound,
  ClipboardList,
  Users,
  MapPin,
  Truck,
  Tag,
  Wallet,
  Receipt,
  HandCoins,
  FileSpreadsheet,
  Layers,
  Fingerprint,
  Calendar,
  DollarSign,
  Settings2,
  Clock,
  ShieldCheck,
  Radio,
  QrCode,
  FileText,
  PenTool,
  Smartphone,
  KeyRound,
  BookOpen,
} from "lucide-react";
import { toiletRoll } from "@lucide/lab";

// Bandera reversible para ocultar el módulo Planta & Producción del menú sin eliminar sus rutas ni componentes
export const OCULTAR_MODULO_PLANTA = true;

// =============================================================================
// MENÚ INTEGRAL DEL ADMINISTRADOR GENERAL (ORGANIZADO POR MÓDULOS COLAPSABLES)
// Permite al Administrador acceder a TODOS los módulos del sistema sin saturar
// el sidebar gracias a los grupos colapsables.
// =============================================================================
export const RutasAdmin = [
  {
    titulo: "Panel General",
    icono: Home,
    ruta: "administracion/inicio",
  },
  {
    titulo: "Gerencia",
    icono: ShieldCheck,
    ruta: "gerencia/inicio",
  },
  {
    titulo: "Usuarios y Seguridad",
    icono: ShieldCheck,
    ruta: "administracion",
    subrutas: [
      { titulo: "Usuarios y Roles", icono: Users, ruta: "roles" },
      { titulo: "Permisos Firma", icono: KeyRound, ruta: "/administracion/permisos-firma" },
      { titulo: "Auditoría", icono: ShieldCheck, ruta: "auditoria" },
      { titulo: "Reportes", icono: ClipboardList, ruta: "auditoria/reportes" },
    ],
  },
  {
    titulo: "Recursos Humanos",
    icono: Fingerprint,
    ruta: "rrhh",
    subrutas: [
      { titulo: "Inicio", icono: Home, ruta: "inicio" },
      { titulo: "Personal", icono: Users, ruta: "empleados" },
      { titulo: "Turnos", icono: Calendar, ruta: "turnos" },
      { titulo: "Asistencia", icono: Clock, ruta: "asistencia" },
      { titulo: "Planillas", icono: DollarSign, ruta: "planillas" },
      { titulo: "Configuración", icono: Settings2, ruta: "configuracion" },
      { titulo: "Reportes", icono: ClipboardList, ruta: "reportes" },
    ],
  },
  {
    titulo: "Logística",
    icono: Truck,
    ruta: "logistica",
    subrutas: [
      { titulo: "Inicio", icono: Home, ruta: "inicio" },
      { titulo: "Clientes", icono: Users, ruta: "clientes" },
      { titulo: "Rutas", icono: MapPin, ruta: "rutas" },
      { titulo: "Despachos", icono: Truck, ruta: "despachos" },
      { titulo: "Almacén", icono: Boxes, ruta: "inventario-precios" },
      { titulo: "Envíos a Sucursales", icono: Truck, ruta: "envios" },
      { titulo: "Despachos Externos", icono: Factory, ruta: "distribuidores" },
      { titulo: "Reportes", icono: ClipboardList, ruta: "reportes" },
    ],
  },
  {
    titulo: "Contabilidad",
    icono: Wallet,
    ruta: "contabilidad",
    subrutas: [
      { titulo: "Inicio", icono: Home, ruta: "inicio" },
      { titulo: "Caja", icono: Wallet, ruta: "caja" },
      { titulo: "Caja Chica", icono: Receipt, ruta: "caja-chica" },
      { titulo: "Aprobaciones", icono: ShieldCheck, ruta: "aprobaciones" },
      { titulo: "Cuentas por Cobrar", icono: HandCoins, ruta: "cuentas-cobrar" },
      { titulo: "Camiones y Precios", icono: Boxes, ruta: "inventario-precios" },
      { titulo: "Notas de Venta", icono: Truck, ruta: "notas-venta" },
      { titulo: "Cuentas por Pagar", icono: Layers, ruta: "cuentas-pagar" },
      { titulo: "Contabilidad General", icono: BookOpen, ruta: "contabilidad-general" },
      { titulo: "Reportes", icono: ClipboardList, ruta: "reportes" },
    ],
  },
  ...(OCULTAR_MODULO_PLANTA
    ? []
    : [
        {
          titulo: "Planta & Producción",
          icono: Factory,
          ruta: "encargado",
          subrutas: [
            { titulo: "Inventario Papel", icono: Boxes, ruta: "bobina-papel/inventario" },
            { titulo: "Inventario Servilleta", icono: SquareStack, ruta: "bobina-servilleta/inventario" },
            { titulo: "Inventario Rodela", icono: Database, ruta: "rodela/inventario" },
            { titulo: "Inventario Empaque", icono: Container, ruta: "empaque/bobina-inventario" },
            { titulo: "Productos Finales", icono: ShelvingUnit, ruta: "producto/inventario" },
          ],
        },
      ]),
];

// =============================================================================
// MENÚ CONTADOR
// =============================================================================
export const RutasContador = [
  {
    titulo: "Inicio",
    icono: Home,
    ruta: "inicio",
  },
  {
    titulo: "Caja",
    icono: Wallet,
    ruta: "caja",
  },
  {
    titulo: "Caja Chica",
    icono: Receipt,
    ruta: "caja-chica",
  },
  {
    titulo: "Aprobaciones",
    icono: ShieldCheck,
    ruta: "aprobaciones",
  },
  {
    titulo: "Cuentas por Cobrar",
    icono: HandCoins,
    ruta: "cuentas-cobrar",
  },
  {
    titulo: "Camiones y Precios",
    icono: Boxes,
    ruta: "inventario-precios",
  },
  {
    titulo: "Notas de Venta",
    icono: Truck,
    ruta: "notas-venta",
  },
  {
    titulo: "Cuentas por Pagar",
    icono: Layers,
    ruta: "cuentas-pagar",
  },
  {
    titulo: "Contabilidad General",
    icono: BookOpen,
    ruta: "/contabilidad/contabilidad-general",
  },
  {
    titulo: "Reportes",
    icono: ClipboardList,
    ruta: "reportes",
  },
];

// =============================================================================
// MENÚ SUPERVISOR
// =============================================================================
export const RutasSupervisor = [
  {
    titulo: "Inicio",
    icono: Home,
    ruta: "inicio",
  },
  {
    titulo: "Clientes",
    icono: Users,
    ruta: "clientes",
  },
  {
    titulo: "Rutas",
    icono: MapPin,
    ruta: "rutas",
  },
  {
    titulo: "Despachos",
    icono: Truck,
    ruta: "despachos",
  },
  {
    titulo: "Almacén",
    icono: Boxes,
    ruta: "inventario-precios",
  },
  {
    titulo: "Envíos a Sucursales",
    icono: Truck,
    ruta: "envios",
  },
  {
    titulo: "Despachos Externos",
    icono: Factory,
    ruta: "distribuidores",
  },
  {
    titulo: "Reportes",
    icono: ClipboardList,
    ruta: "reportes",
  },
];

// =============================================================================
// MENÚ PLANTA / PRODUCCIÓN (ENCARGADO & OPERADOR)
// =============================================================================
export const RutasNavBar = [
  {
    titulo: "Inicio",
    icono: Home,
    ruta: "inicio",
  },
  {
    titulo: "Bobina Papel",
    icono: toiletRoll,
    esIconoLab: true,
    ruta: "bobina-papel",
    subrutas: [
      { titulo: "Inventario", icono: Boxes, ruta: "inventario" },
      { titulo: "Producción", icono: Factory, ruta: "produccion" },
    ],
  },
  {
    titulo: "Bobina Servilleta",
    icono: SquareStack,
    ruta: "bobina-servilleta",
    subrutas: [
      { titulo: "Inventario", icono: Boxes, ruta: "inventario" },
      { titulo: "Producción", icono: Factory, ruta: "produccion" },
    ],
  },
  {
    titulo: "Rodela",
    icono: Database,
    ruta: "rodela",
    subrutas: [
      { titulo: "Inventario", icono: Boxes, ruta: "inventario" },
      { titulo: "Producción", icono: Factory, ruta: "produccion" },
    ],
  },
  {
    titulo: "Empaque",
    icono: Container,
    ruta: "empaque",
    subrutas: [
      {
        titulo: "Bobina",
        icono: Database,
        ruta: "bobina-inventario",
      },
    ],
  },
  {
    titulo: "Productos",
    icono: ShelvingUnit,
    ruta: "producto",
    subrutas: [{ titulo: "Inventario", icono: Boxes, ruta: "inventario" }],
  },
  {
    titulo: "Reportes",
    icono: ClipboardList,
    ruta: "reportes/inicio",
    isLider: true,
  },
];

export const RutasReportes = [
  {
    titulo: "Inicio",
    icono: Home,
    ruta: "inicio",
  },
  {
    titulo: "Bobina Papel",
    icono: toiletRoll,
    esIconoLab: true,
    ruta: "bobina-papel",
    subrutas: [
      { titulo: "Inventario", icono: Boxes, ruta: "inventario" },
      { titulo: "Producción", icono: Factory, ruta: "produccion" },
    ],
  },
  {
    titulo: "Bobina Servilleta",
    icono: SquareStack,
    ruta: "bobina-servilleta",
    subrutas: [
      { titulo: "Inventario", icono: Boxes, ruta: "inventario" },
      { titulo: "Producción", icono: Factory, ruta: "produccion" },
    ],
  },
  {
    titulo: "Rodela",
    icono: Database,
    ruta: "rodela",
    subrutas: [
      { titulo: "Inventario", icono: Boxes, ruta: "inventario" },
    ],
  },
  {
    titulo: "Volver a la Planta",
    icono: Factory,
    ruta: "",
  },
];
