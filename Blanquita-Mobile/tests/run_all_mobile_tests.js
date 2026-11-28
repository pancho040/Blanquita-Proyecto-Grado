/**
 * Ejecutor Central de Pruebas de la Aplicación Móvil (Fase 1.1)
 * Sistema ERP Papelera Blanquita
 */

const { spawnSync } = require("child_process");
const path = require("path");

const testFiles = [
  "test_fase_1_base_comun.test.js",
  "test_cierre_sesion_completo.test.js",
  "test_subagente_b_auth_offline.test.js",
  "test_componentes_design_system.test.js",
  "calcular_contraste.js",
  "test_fase1_2_componentes_y_frescura.test.js",
  "test_fase1_3_app_versiones_y_cola.test.js",
  "test_componentes_react_test_renderer.test.js",
  "test_fase2_flujos_chofer.test.js",
  "test_sync_queue.test.js",
  "test_sync_subida_archivos.test.js",
  "test_pantallas_react_test_renderer.test.js",
  "test_smoke_pantallas_completas.test.js",
  "test_fase3_pantallas_y_cliente.test.js",
  "test_subagente_c_d_sync_entrega_compuesta.test.js",
  "test_token_refresh_persistencia.test.js",
  "test_subagente_b_websocket_banner.test.js",
  "test_flujo_completo_ruta_carga_cliente_historial.test.js",
  "test_entrega_editable_frecuencia_y_notificaciones.test.js",
  "test_ws_url_dinamica.test.js",
  "test_calculo_entrega_contrato.test.js",
  "test_sse_service_mobile.test.js",
  "test_fase8_flujo_firma_movil.test.js",
  "test_detail_objeto.test.js",
  "test_bloque5_precios_pedido_fardos.test.js",
  "test_bloque5_catalogo_desnormalizado.test.js",
  "test_tema_dark_mode_y_componentes.test.js",
];

console.log("==================================================================");
console.log("  SUITE CENTRAL DE PRUEBAS MÓVILES - BLANQUITA CHOFERES (FASE 1.1) ");
console.log("==================================================================\n");

let exitCodeTotal = 0;
let testsPasados = 0;

for (const file of testFiles) {
  const filePath = path.join(__dirname, file);
  console.log(`>>> Ejecutando: ${file}`);
  const result = spawnSync("node", [filePath], { 
    stdio: "inherit",
    cwd: path.resolve(__dirname, "..")
  });
  if (result.status === 0) {
    testsPasados++;
    console.log(`[OK] ${file} completado con éxito.\n`);
  } else {
    exitCodeTotal = result.status;
    console.error(`[FAIL] ${file} falló con código ${result.status}.\n`);
  }
}

console.log("==================================================================");
console.log(`RESULTADO FINAL MÓVIL: ${testsPasados}/${testFiles.length} suites pasadas.`);
console.log("==================================================================");

process.exit(exitCodeTotal);
