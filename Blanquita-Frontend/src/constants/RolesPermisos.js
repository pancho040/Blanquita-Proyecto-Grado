/**
 * Configuración de Roles y Permisos del Sistema Blanquita
 * Definición centralizada de roles y permisos del sistema.
 */

export const MODULOS_SISTEMA = [
  {
    id: "contabilidad",
    nombre: "Contabilidad & Tesorería",
    prefijo: "contabilidad",
    descripcion: "Flujo de caja, arqueos, rendición de rutas, bancos, cuentas por cobrar, pagos y auditoría de inventario",
    partes: [
      { id: "inicio", nombre: "Panel Contable", ruta: "inicio", descripcion: "Dashboard financiero y métricas de tesorería" },
      { id: "caja", nombre: "Flujo de Caja & Rendición", ruta: "caja", descripcion: "Apertura, arqueo, movimientos diarios y liquidación de choferes" },
      { id: "caja-chica", nombre: "Caja Chica", ruta: "caja-chica", descripcion: "Vales y solicitudes de caja chica" },
      { id: "aprobaciones", nombre: "Centro de Aprobaciones", ruta: "aprobaciones", descripcion: "Auditoría y validación de cobros QR y vales de caja chica" },
      { id: "bancos", nombre: "Gestión de Bancos", ruta: "bancos", descripcion: "Cuentas bancarias y conciliaciones" },
      { id: "cuentas-cobrar", nombre: "Cuentas por Cobrar", ruta: "cuentas-cobrar", descripcion: "Cartera de clientes, mora y cobranzas" },
      { id: "inventario-precios", nombre: "Inventario & Precios", ruta: "inventario-precios", descripcion: "Stock en galpón valorizado, auditoría en camiones y tarifario oficial" },
      { id: "notas-venta", nombre: "Notas de Venta", ruta: "notas-venta", descripcion: "Registro y auditoría de notas de despacho" },
      { id: "cuentas-pagar", nombre: "Cuentas por Pagar", ruta: "cuentas-pagar", descripcion: "Obligaciones con proveedores y compras" },
      { id: "contabilidad-general", nombre: "Contabilidad General", ruta: "contabilidad-general", descripcion: "Plan de cuentas, asientos de partida doble, libro diario, mayor, sumas y saldos, balances y RCV" },
      { id: "reportes", nombre: "Reportes Contables", ruta: "reportes", descripcion: "Centros de análisis y reportes formales" },
    ],
  },
  {
    id: "logistica",
    nombre: "Logística & Rutas",
    prefijo: "logistica",
    descripcion: "Clientes, zonas, rutas de reparto, despachos diarios, stock y flota",
    partes: [
      { id: "inicio", nombre: "Panel Logística", ruta: "inicio", descripcion: "Dashboard de operaciones y flota" },
      { id: "clientes", nombre: "Clientes y Puntos de Venta", ruta: "clientes", descripcion: "Cartera y georreferenciación de clientes" },
      { id: "rutas", nombre: "Rutas de Reparto", ruta: "rutas", descripcion: "Trazado de rutas y ordenamiento de paradas" },
      { id: "asignaciones", nombre: "Despachos y Asignaciones", ruta: "asignaciones", descripcion: "Programación de salidas y actas de carga de stock" },
      { id: "inventario-precios", nombre: "Control de Stock y Precios", ruta: "inventario-precios", descripcion: "Stock en almacén, existencias en camiones y tarifario" },
      { id: "envios", nombre: "Envíos entre Sedes / Planta", ruta: "envios", descripcion: "Traslados de inventario y mermas en tránsito" },
      { id: "distribuidores", nombre: "Distribuidores", ruta: "distribuidores", descripcion: "Gestión de pedidos de distribuidores" },
      { id: "reportes", nombre: "Reportes Logística", ruta: "reportes", descripcion: "Efectividad de reparto y despachos" },
    ],
  },
  {
    id: "rrhh",
    nombre: "Recursos Humanos & Planillas",
    prefijo: "rrhh",
    descripcion: "Personal, control biométrico, cronogramas de turno y planillas salariales",
    partes: [
      { id: "inicio", nombre: "Panel RRHH", ruta: "inicio", descripcion: "Métricas generales de personal" },
      { id: "empleados", nombre: "Personal y Empleados", ruta: "empleados", descripcion: "Fichas laborales y contratos" },
      { id: "turnos", nombre: "Cronograma de Turnos", ruta: "turnos", descripcion: "Planificación de turnos de planta y reparto" },
      { id: "asistencia", nombre: "Control de Asistencia", ruta: "asistencia", descripcion: "Marcaciones biométricas y faltas" },
      { id: "planillas", nombre: "Planillas Salariales", ruta: "planillas", descripcion: "Cálculo de sueldos y aportes de ley" },
      { id: "configuracion", nombre: "Configuración Laboral", ruta: "configuracion", descripcion: "Parámetros y porcentajes de ley" },
      { id: "reportes", nombre: "Reportes de Personal", ruta: "reportes", descripcion: "Historial de asistencia y finiquitos" },
    ],
  },
  {
    id: "produccion",
    nombre: "Planta & Producción",
    prefijo: "encargado",
    descripcion: "Inventarios de materia prima, bobinas papel, servilleta, rodelas y empaques",
    partes: [
      { id: "bobina-papel/inventario", nombre: "Inventario Bobina Papel", ruta: "bobina-papel/inventario", descripcion: "Stock de bobinas de papel crudo" },
      { id: "bobina-papel/produccion", nombre: "Producción Bobina Papel", ruta: "bobina-papel/produccion", descripcion: "Órdenes de corte y rebobinado" },
      { id: "bobina-servilleta/inventario", nombre: "Inventario Bobina Servilleta", ruta: "bobina-servilleta/inventario", descripcion: "Stock de sub-bobinas de servilleta" },
      { id: "bobina-servilleta/produccion", nombre: "Producción Servilleta", ruta: "bobina-servilleta/produccion", descripcion: "Órdenes de doblado e impresión" },
      { id: "rodela/inventario", nombre: "Inventario Rodela", ruta: "rodela/inventario", descripcion: "Stock de rodelas de corte" },
      { id: "rodela/produccion", nombre: "Producción Rodela", ruta: "rodela/produccion", descripcion: "Control de rodelas" },
      { id: "empaque/bobina-inventario", nombre: "Inventario Empaque", ruta: "empaque/bobina-inventario", descripcion: "Bolsas Java y empaques plásticos" },
      { id: "producto/inventario", nombre: "Productos Finales", ruta: "producto/inventario", descripcion: "Inventario de producto terminado de fábrica" },
      { id: "reportes/inicio", nombre: "Reportes Planta", ruta: "reportes/inicio", descripcion: "Eficiencia y mermas de planta" },
    ],
  },
  {
    id: "administracion",
    nombre: "Administración & Seguridad",
    prefijo: "administracion",
    descripcion: "Gestión de roles, permisos, usuarios del sistema y auditoría",
    partes: [
      { id: "inicio", nombre: "Panel General", ruta: "inicio", descripcion: "Visión integral de operaciones" },
      { id: "roles", nombre: "Roles y Permisos", ruta: "roles", descripcion: "Gestión de accesos dinámicos" },
      { id: "auditoria", nombre: "Auditoría del Sistema", ruta: "auditoria", descripcion: "Trazabilidad de acciones de usuarios" },
      { id: "auditoria/reportes", nombre: "Reportes de Auditoría", ruta: "auditoria/reportes", descripcion: "Descarga de bitácoras de auditoría" },
      { id: "gerencia/inicio", nombre: "Gerencia General", ruta: "gerencia/inicio", descripcion: "Métricas ejecutivas de la empresa" },
    ],
  },
];

export const ACCIONES_PERMISO = [
  { id: "ver", label: "Lectura / Ver", color: "text-blue-600" },
  { id: "crear", label: "Crear", color: "text-emerald-600" },
  { id: "editar", label: "Editar", color: "text-amber-600" },
  { id: "eliminar", label: "Eliminar", color: "text-rose-600" },
  { id: "aprobar", label: "Aprobar / Cerrar", color: "text-purple-600" },
];

export const ROLES_CONFIG = [
  {
    id: 3,
    codigo: "admin",
    nombre: "Administrador General",
    descripcion: "Acceso total de supervisión, auditoría y configuración de todos los módulos.",
    badgeColor: "bg-purple-100 text-purple-800 border-purple-200",
    permisosPorDefecto: {
      administracion: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
      rrhh: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
      contabilidad: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
      logistica: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
      produccion: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
    },
  },
  {
    id: 4,
    codigo: "contador",
    nombre: "Contador / Tesorería",
    descripcion: "Control exhaustivo de flujo de caja, arqueos, caja chica, bancos y estados financieros.",
    badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-200",
    permisosPorDefecto: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: false, editar: true, eliminar: false, aprobar: true },
      contabilidad: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
      logistica: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 5,
    codigo: "supervisor",
    nombre: "Supervisor de Logística",
    descripcion: "Gestión comercial de clientes, trazado de rutas, tarifas y despachos diarios.",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-200",
    permisosPorDefecto: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
      produccion: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 2,
    codigo: "encargado",
    nombre: "Encargado de Producción",
    descripcion: "Control de materias primas, bobinas, órdenes de fabricación y stock de planta.",
    badgeColor: "bg-blue-100 text-blue-800 border-blue-200",
    permisosPorDefecto: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
    },
  },
  {
    id: 1,
    codigo: "operador",
    nombre: "Operador de Planta",
    descripcion: "Visualización de turnos, registro de asistencia y órdenes de corte asignadas.",
    badgeColor: "bg-slate-100 text-slate-800 border-slate-200",
    permisosPorDefecto: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 6,
    codigo: "repartidor",
    nombre: "Agente de Reparto",
    descripcion: "Consulta de hoja de despacho y verificación de entrega a puntos de venta.",
    badgeColor: "bg-teal-100 text-teal-800 border-teal-200",
    permisosPorDefecto: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: true, crear: false, editar: true, eliminar: false, aprobar: false },
      produccion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
];

// Usuarios iniciales del sistema para administración
export const USUARIOS_INICIALES = [
  // GERENCIA
  {
    id: 13,
    nombre: "Don Osvaldo Téllez",
    usuario: "gerente_general",
    correo: "10369746@papelblanquita.invalid",
    ci: "10369746",
    celular: "70000000",
    idRol: 3,
    idSucursal: "todas",
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  // CONTABILIDAD
  {
    id: 26,
    nombre: "Lic. Mateo Alejandro Morales Ramos",
    usuario: "contador_sucre",
    correo: "8001010@papelblanquita.invalid",
    ci: "8001010",
    celular: "71001010",
    idRol: 4,
    idSucursal: 1, // Sucre
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 27,
    nombre: "Lic. Carmen Elena Vaca Guzmán",
    usuario: "contador_potosi",
    correo: "8002010@papelblanquita.invalid",
    ci: "8002010",
    celular: "72002010",
    idRol: 4,
    idSucursal: 2, // Potosí
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 28,
    nombre: "Lic. Roberto Carlos Flores Terán",
    usuario: "contador_multisede",
    correo: "8003010@papelblanquita.invalid",
    ci: "8003010",
    celular: "73003010",
    idRol: 4,
    idSucursal: "todas", // Multisede
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  // LOGÍSTICA
  {
    id: 21,
    nombre: "René Carlos Torres Alba",
    usuario: "supervisor_sucre",
    correo: "8001001@papelblanquita.invalid",
    ci: "8001001",
    celular: "71001001",
    idRol: 5,
    idSucursal: 1, // Sucre
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 22,
    nombre: "Gonzalo Hugo Flores Peñaranda",
    usuario: "supervisor_potosi",
    correo: "8002001@papelblanquita.invalid",
    ci: "8002001",
    celular: "72002001",
    idRol: 5,
    idSucursal: 2, // Potosí
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 29,
    nombre: "Ing. Sergio Marcelo Ramos Calvimontes",
    usuario: "supervisor_multisede",
    correo: "8003020@papelblanquita.invalid",
    ci: "8003020",
    celular: "73003020",
    idRol: 5,
    idSucursal: "todas", // Multisede
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 23,
    nombre: "Ramiro Luis Gutiérrez Sosa",
    usuario: "chofer_sucre",
    correo: "8001002@papelblanquita.invalid",
    ci: "8001002",
    celular: "71001002",
    idRol: 6,
    idSucursal: 1, // Sucre
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 9,
    nombre: "Marcos Condori",
    usuario: "chofer_marcos_condori",
    correo: "7891001@papelblanquita.invalid",
    ci: "7891001",
    celular: "71001003",
    idRol: 6,
    idSucursal: 1, // Sucre (Ruta 101)
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 10,
    nombre: "Alejandro Vargas",
    usuario: "chofer_alejandro_vargas",
    correo: "7891002@papelblanquita.invalid",
    ci: "7891002",
    celular: "71001004",
    idRol: 6,
    idSucursal: 1, // Sucre (Ruta 102)
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 11,
    nombre: "Rodrigo Quispe",
    usuario: "chofer_rodrigo_quispe",
    correo: "7891003@papelblanquita.invalid",
    ci: "7891003",
    celular: "71001005",
    idRol: 6,
    idSucursal: 1, // Sucre (Ruta 103)
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 24,
    nombre: "Jaime Alberto Villegas Copa",
    usuario: "chofer_potosi_1",
    correo: "8002002@papelblanquita.invalid",
    ci: "8002002",
    celular: "72002002",
    idRol: 6,
    idSucursal: 2, // Potosí
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  {
    id: 25,
    nombre: "Milton Roxana Choque Quispe",
    usuario: "chofer_potosi_2",
    correo: "8002003@papelblanquita.invalid",
    ci: "8002003",
    celular: "72002003",
    idRol: 6,
    idSucursal: 2, // Potosí
    activo: true,
    personalizado: false,
    permisosPersonalizados: null,
  },
  // RECURSOS HUMANOS
  {
    id: 30,
    nombre: "Lic. Patricia Eugenia Morales Soliz",
    usuario: "rrhh_sucre",
    correo: "8001030@papelblanquita.invalid",
    ci: "8001030",
    celular: "71001030",
    idRol: 5,
    idSucursal: 1, // Sucre
    activo: true,
    personalizado: true,
    permisosPersonalizados: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: true, editar: true, eliminar: false, aprobar: true },
      contabilidad: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 31,
    nombre: "Lic. Javier Fernando Paredes Cruz",
    usuario: "rrhh_potosi",
    correo: "8002030@papelblanquita.invalid",
    ci: "8002030",
    celular: "72002030",
    idRol: 5,
    idSucursal: 2, // Potosí
    activo: true,
    personalizado: true,
    permisosPersonalizados: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: true, editar: true, eliminar: false, aprobar: true },
      contabilidad: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 32,
    nombre: "Lic. Valeria Andrea Mercado Paz",
    usuario: "rrhh_multisede",
    correo: "8003030@papelblanquita.invalid",
    ci: "8003030",
    celular: "73003030",
    idRol: 5,
    idSucursal: "todas", // Multisede
    activo: true,
    personalizado: true,
    permisosPersonalizados: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true },
      contabilidad: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  // ACCESO PARCIAL / HÍBRIDO WEB
  {
    id: 33,
    nombre: "Andrea Sofía Durán Méndez",
    usuario: "hibrido_despacho_cxc_sucre",
    correo: "8001040@papelblanquita.invalid",
    ci: "8001040",
    celular: "71001040",
    idRol: 5,
    idSucursal: 1, // Sucre
    activo: true,
    personalizado: true,
    permisosPersonalizados: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: true, crear: true, editar: true, eliminar: false, aprobar: true },
      produccion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 34,
    nombre: "Mauricio José Alarcón Pinto",
    usuario: "hibrido_operaciones_asistencia_potosi",
    correo: "8002040@papelblanquita.invalid",
    ci: "8002040",
    celular: "72002040",
    idRol: 5,
    idSucursal: 2, // Potosí
    activo: true,
    personalizado: true,
    permisosPersonalizados: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: true, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: true, crear: true, editar: true, eliminar: false, aprobar: false },
      produccion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 35,
    nombre: "Lic. Álvaro Esteban Campero Daza",
    usuario: "hibrido_auditor_operaciones_multisede",
    correo: "8003040@papelblanquita.invalid",
    ci: "8003040",
    celular: "73003040",
    idRol: 5,
    idSucursal: "todas", // Multisede
    activo: true,
    personalizado: true,
    permisosPersonalizados: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      logistica: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
  {
    id: 36,
    nombre: "Lic. Gabriela Beatriz Salinas Rios",
    usuario: "hibrido_tesoreria_personal_multisede",
    correo: "8003050@papelblanquita.invalid",
    ci: "8003050",
    celular: "73003050",
    idRol: 4,
    idSucursal: "todas", // Multisede
    activo: true,
    personalizado: true,
    permisosPersonalizados: {
      administracion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
      rrhh: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      contabilidad: { ver: true, crear: true, editar: true, eliminar: false, aprobar: false },
      logistica: { ver: true, crear: false, editar: false, eliminar: false, aprobar: false },
      produccion: { ver: false, crear: false, editar: false, eliminar: false, aprobar: false },
    },
  },
];

export const CLAVE_STORAGE_USERS = "blanquita_roles_usuarios";
export const CLAVE_COOKIE_PERMISOS = "blanquita_permisos_usuario";

/**
 * Obtiene la lista completa de partes/submódulos de un módulo
 */
export function obtenerListaPartesModulo(moduloId) {
  const mod = MODULOS_SISTEMA.find((m) => m.id === moduloId);
  return mod?.partes || [];
}

/**
 * Obtiene los permisos efectivos de un usuario combinando su rol base y sus permisos personalizados
 */
export function obtenerPermisosEfectivosUsuario(usuario) {
  if (!usuario) return {};

  const idRol = Number(usuario.IdRol || usuario.idRol || 0);
  const esAdmin = Boolean(usuario.IsAdmin || usuario.esAdmin || idRol === 3);

  // Normalizar estructura base para todos los módulos
  const permisosEfectivos = {};
  for (const mod of MODULOS_SISTEMA) {
    // Si es Administrador General, tiene acceso total a todo
    if (esAdmin) {
      permisosEfectivos[mod.id] = {
        accesoTotal: true,
        ver: true,
        crear: true,
        editar: true,
        eliminar: true,
        aprobar: true,
        partes: {},
      };
      if (mod.partes) {
        mod.partes.forEach((p) => {
          permisosEfectivos[mod.id].partes[p.id] = true;
        });
      }
      continue;
    }

    const rolCfg = ROLES_CONFIG.find((r) => r.id === idRol);
    const baseMod = rolCfg?.permisosPorDefecto?.[mod.id] || {};
    const tieneAccesoBase = Boolean(baseMod.ver);

    permisosEfectivos[mod.id] = {
      accesoTotal: tieneAccesoBase,
      ver: tieneAccesoBase,
      crear: Boolean(baseMod.crear),
      editar: Boolean(baseMod.editar),
      eliminar: Boolean(baseMod.eliminar),
      aprobar: Boolean(baseMod.aprobar),
      partes: {},
    };

    if (mod.partes) {
      mod.partes.forEach((p) => {
        // Por defecto, hereda el acceso del módulo salvo excepciones de rol
        let tieneParte = tieneAccesoBase;
        // El supervisor no hace cierres ni cobros de entregas
        if (idRol === 5 && mod.id === "logistica" && p.id === "cierre-turno") {
          tieneParte = false;
        }
        permisosEfectivos[mod.id].partes[p.id] = tieneParte;
      });
    }
  }

  // Si el usuario tiene permisos personalizados, aplicarlos como override directo
  const esPersonalizado = Boolean(usuario.personalizado);
  const customPerms = usuario.permisosPersonalizados;

  if (esPersonalizado && customPerms && typeof customPerms === "object") {
    for (const [modId, conf] of Object.entries(customPerms)) {
      if (!permisosEfectivos[modId]) {
        permisosEfectivos[modId] = { accesoTotal: false, partes: {} };
      }

      if (conf.accesoTotal !== undefined) {
        permisosEfectivos[modId].accesoTotal = Boolean(conf.accesoTotal);
      } else if (conf.ver !== undefined) {
        permisosEfectivos[modId].accesoTotal = Boolean(conf.ver);
      }

      // Si tiene partes específicas configuradas, sobrescribir una por una
      if (conf.partes && typeof conf.partes === "object") {
        for (const [parteId, val] of Object.entries(conf.partes)) {
          permisosEfectivos[modId].partes[parteId] = Boolean(val);
        }
      }

      // Acciones CRUD
      ["ver", "crear", "editar", "eliminar", "aprobar"].forEach((acc) => {
        if (conf[acc] !== undefined) {
          permisosEfectivos[modId][acc] = Boolean(conf[acc]);
        }
      });
    }
  }

  return permisosEfectivos;
}

/**
 * Determina si un usuario tiene acceso a una ruta específica del sistema
 * @param {object} usuario - Datos del usuario autenticado
 * @param {string} ruta - Ruta solicitada (ej. "/contabilidad/cuentas-cobrar")
 * @returns {boolean}
 */
export function usuarioTieneAccesoRuta(usuario, ruta) {
  if (!usuario) return false;
  const idRol = Number(usuario.IdRol || usuario.idRol || 0);
  const esAdmin = Boolean(usuario.IsAdmin || usuario.esAdmin || idRol === 3);

  const rutaNorm = ("/" + (ruta || "")).replace(/\/+/g, "/").replace(/\/$/, "");

  // Regla absoluta: /administracion/roles y /administracion/roles son exclusivos del Gerente General (IdRol = 3)
  if (rutaNorm.startsWith("/administracion/roles") || rutaNorm.startsWith("/administracion/roles")) {
    return idRol === 3;
  }

  // Gerente General o IsAdmin tiene acceso a todo
  if (esAdmin) return true;

  // Acceso garantizado a rutas base del rol asignado
  if (rutaNorm.startsWith("/repartidor") && idRol === 6) return true;
  if (rutaNorm.startsWith("/operador") && idRol === 1) return true;

  // Rutas públicas de sesión y perfil
  if (rutaNorm === "/" || rutaNorm === "/inicio" || rutaNorm.endsWith("/perfil") || rutaNorm === "/sidebar-test") {
    return true;
  }

  const permisos = obtenerPermisosEfectivosUsuario(usuario);

  // Mapear la ruta al módulo correspondiente (admite prefijo heredado como /contador o por dominio como /contabilidad)
  for (const mod of MODULOS_SISTEMA) {
    const prefijos = ["/" + mod.prefijo, "/" + mod.id];
    const matchPrefijo = prefijos.find((p) => rutaNorm.startsWith(p));
    if (matchPrefijo) {
      const restoRuta = rutaNorm.slice(matchPrefijo.length).replace(/^\/+/, "");
      const modPermiso = permisos[mod.id];
      if (!modPermiso) return false;

      // Si no hay resto de ruta (ej. /contador o /supervisor), basta con tener acceso al módulo o alguna parte
      if (!restoRuta || restoRuta === "inicio") {
        if (modPermiso.accesoTotal || modPermiso.ver) return true;
        return Object.values(modPermiso.partes || {}).some(Boolean);
      }

      // Mapeo de compatibilidad / alias para rutas consolidadas
      const ALIAS_RUTAS = {
        "cierre-ruta": "caja",
        "inventario-camion": "inventario-precios",
        "inventario-comercial": "inventario-precios",
        "precios": "inventario-precios",
        "aprobacion-qr": "aprobaciones",
        "aprobacion-caja-chica": "aprobaciones",
      };
      const rutaTarget = ALIAS_RUTAS[restoRuta] || restoRuta;

      // Si tiene acceso total al módulo
      if (modPermiso.accesoTotal === true) {
        // Verificar si la parte no fue apagada explícitamente
        if (modPermiso.partes && (modPermiso.partes[rutaTarget] === false || modPermiso.partes[restoRuta] === false)) {
          return false;
        }
        return true;
      }

      // Si no tiene acceso total, buscar coincidencia en las partes activadas
      if (modPermiso.partes) {
        // Coincidencia exacta o por prefijo (ej. "inventario-precios" o "caja")
        for (const [parteId, activo] of Object.entries(modPermiso.partes)) {
          if (
            activo &&
            (parteId === rutaTarget ||
              rutaTarget.startsWith(parteId) ||
              parteId === restoRuta ||
              restoRuta.startsWith(parteId))
          ) {
            return true;
          }
        }
      }

      return false;
    }
  }

  return false;
}

/**
 * Recupera el usuario con sus permisos actualizados desde el almacenamiento local si existen
 */
export function obtenerUsuarioConPermisosGuardados(usuarioBase) {
  if (!usuarioBase) return null;
  if (typeof window === "undefined") return usuarioBase;

  try {
    const raw = window.localStorage.getItem(CLAVE_STORAGE_USERS);
    if (!raw) return usuarioBase;
    const lista = JSON.parse(raw);
    const uid = Number(usuarioBase.IdUsuario || usuarioBase.id);
    const match = lista.find((u) => Number(u.id) === uid);
    if (match) {
      return {
        ...usuarioBase,
        idRol: match.idRol ?? usuarioBase.IdRol,
        IdRol: match.idRol ?? usuarioBase.IdRol,
        idSucursal: match.idSucursal ?? usuarioBase.IdSucursal,
        IdSucursal: match.idSucursal ?? usuarioBase.IdSucursal,
        personalizado: Boolean(match.personalizado),
        permisosPersonalizados: match.permisosPersonalizados,
      };
    }
  } catch {}
  return usuarioBase;
}

/**
 * Guarda los permisos personalizados de un usuario y sincroniza la cookie para SSR
 */
export function guardarPermisosUsuarioEnCliente(usuarioId, permisosPersonalizados, personalizado = true) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(CLAVE_STORAGE_USERS);
    let lista = raw ? JSON.parse(raw) : USUARIOS_INICIALES;
    const uid = Number(usuarioId);

    let encontrado = false;
    lista = lista.map((u) => {
      if (Number(u.id) === uid) {
        encontrado = true;
        return {
          ...u,
          personalizado,
          permisosPersonalizados: personalizado ? permisosPersonalizados : null,
        };
      }
      return u;
    });
    if (!encontrado && uid > 0) {
      lista.push({
        id: uid,
        personalizado,
        permisosPersonalizados: personalizado ? permisosPersonalizados : null,
      });
    }

    window.localStorage.setItem(CLAVE_STORAGE_USERS, JSON.stringify(lista));

    // Guardar en cookie para que middleware.js y SSR lo lean de inmediato
    const cookiePayload = encodeURIComponent(
      JSON.stringify({
        usuarioId: uid,
        personalizado,
        permisos: permisosPersonalizados,
      })
    );
    document.cookie = `${CLAVE_COOKIE_PERMISOS}_${uid}=${cookiePayload};path=/;max-age=2592000;SameSite=Lax`;
  } catch {}
}
