# Ajustes Técnicos y Lecciones Aprendidas de Fase 2 para Fases Siguientes (Fases 3 a 6)

Este documento recopila las especificaciones técnicas, hallazgos criptográficos y contratos de interfaz descubiertos durante la implementación de la **Fase 2 (Servicio de Firma pyHanko, Criptografía X.509 y Layout)**, requeridos para garantizar una integración fluida en las Fases 3, 4, 5 y 6.

---

## 1. Formato y Coordinación de Campos de Firma con ReportLab (Fase 3)

### Convención de Nombres AcroForm
- Los campos de firma digital generados en el PDF deben seguir estrictamente el patrón:
  ```text
  Firma_{clave}  (ej: Firma_ELABORADO_POR, Firma_REVISADO_POR, Firma_APROBADO_POR)
  ```
  La clave debe validar la expresión regular `^[A-Z0-9_]{1,32}$`.

### Sistema de Coordenadas y Orientación
- En PDF (ReportLab y pyHanko), el origen `(0, 0)` se ubica en la **esquina inferior izquierda** de la página.
- La caja delimitadora (`box`) requerida por pyHanko es una tupla de 4 puntos en orden `(x1, y1, x2, y2)` donde:
  - `x1`: margen izquierdo del slot.
  - `y1`: margen inferior del slot.
  - `x2 = x1 + ancho`: margen derecho del slot.
  - `y2 = y1 + alto`: margen superior del slot.
- **Indexación de páginas:** ReportLab y los requerimientos de usuario utilizan páginas base 1 (`pagina = 10`), mientras que pyHanko indexa internamente las páginas en base 0 (`on_page = slot.pagina - 1`). `PdfFirmaService.preparar_campos()` realiza esta conversión de forma automática.

### Reserva de Espacio en Plantillas ReportLab
- Al compilar el PDF original en la Fase 3 con ReportLab:
  - Si el reporte es de 1 página (documento corto / nota de entrega): reservar un margen inferior de al menos `120 pt` para ubicar `layout_pie_documento_corto`.
  - Si el reporte es extenso (ej. Bobina Papel de 10 páginas): reservar el tercio inferior de la última página o generar una **Hoja de Firmas y Control** al final del documento.
  - La plantilla puede dibujar el marco visual y el título del slot (ej: `[1] ELABORADO POR`), pero **no debe colocar texto dentro del rectángulo del slot**, ya que el sello criptográfico de pyHanko estampará allí la imagen de la rúbrica y los metadatos de auditoría.

---

## 2. Coordinación de Coordenadas de LayoutFirmas con Generadores Existentes

1. **Determinación Dinámica de la Última Página:**
   - Una vez compilado el PDF por el servicio generador de ReportLab (`io.BytesIO`), se inspecciona el número total de páginas con:
     ```python
     reader = PdfFileReader(io.BytesIO(pdf_bytes))
     total_paginas = int(reader.root["/Pages"]["/Count"])
     ```
   - Los slots se generan fijando `pagina=total_paginas`.
2. **Persistencia del Layout en Base de Datos:**
   - La lista de slots calculada debe persistirse en formato JSON (`serializar_slots(slots)`) en la tabla `ReporteFirmableVersion` o retornarse en los endpoints para que el frontend conozca de antemano la posición y rol habilitado para cada firma.

---

## 3. Headers Necesarios para el Streaming de PDFs Firmados (Fase 4)

Para la descarga y visualización en navegadores sin caché corrupta y con verificación de integridad:
```http
HTTP/1.1 200 OK
Content-Type: application/pdf
Content-Disposition: inline; filename="reporte_firmado_{CodigoVerificacion}.pdf"
Content-Length: {tamano_bytes}
ETag: "{Sha256Actual}"
Cache-Control: private, no-transform, max-age=0, must-revalidate
X-Content-Type-Options: nosniff
Access-Control-Expose-Headers: ETag, Content-Disposition
```
- El uso de `inline` permite que el navegador abra el visualizador PDF integrado en un iframe modal sin forzar descarga inmediata.
- `ETag` con el hash SHA-256 del PDF firmado permite a clientes y auditorías verificar la inmutabilidad sin reprocesar el binario.

---

## 4. Recomendaciones para la Experiencia de Firma en Frontend (Fase 5)

1. **Captura de Firma en Canvas:**
   - El canvas de firma del usuario debe exportar la rúbrica en formato PNG con **fondo transparente** (`image/png`). Si tuviera fondo blanco opaco, taparía el marco guía del reporte.
   - El tamaño estándar sugerido para el canvas de captura es `400 x 160 px` (aspect ratio 2.5:1).
2. **Re-autenticación y Consentimiento Explícito (Step-Up):**
   - El modal de firma debe mostrar:
     - Previsualización del reporte (iframe PDF).
     - El slot que el usuario va a ocupar (ej. "Firmar como: Jefe de Planta").
     - Texto legal inmutable de consentimiento (checkbox obligatorio).
     - Campo de contraseña + código MFA TOTP de 6 dígitos.
   - Al aceptar, el frontend solicita el ticket de Step-Up (`POST /firma/tickets`), y luego llama al endpoint de firma (`POST /firma/reportes/{id}/firmar`) enviando el ticket.
3. **Indicador Visual de Proceso:**
   - La firma incremental criptográfica y sellado PAdES toma entre 0.3s y 0.8s en memoria. El botón debe mostrar spinner ("Firmando criptográficamente...") para prevenir dobles clics antes de recibir la confirmación de la cadena de hashes.

---

## 5. Criptografía y Entornos (Producción vs Desarrollo)

- En **Desarrollo:** El sistema utiliza un certificado autofirmado corporativo RSA 3072 (`Papelera Blanquita S.R.L. (DEV)`) generado por `app/cli/generar_certificado_dev.py` y almacenado en `dev_certs/` (ignorado por git).
- En **Producción:** `CertificadoService` bloquea el arranque si detecta `"DEV"` en el CN o si el certificado es autofirmado (`issuer == subject`). En producción se debe cargar el certificado PKCS#12 emitido por una entidad certificadora autorizada (ADSIB u homóloga) configurando:
  ```env
  CERTIFICADO_X509_P12_B64=<cadena_base64>
  CERTIFICADO_X509_PASSWORD=<contrasena_segura>
  ```
- **TSA (Sellado de Tiempo RFC 3161) — Falla CERRADA:** La variable `TSA_URL` es opcional.
  - Sin `TSA_URL` configurada: Cero llamadas de red, firma PAdES con la hora del servidor y `tsa_usado=False`.
  - Con `TSA_URL` configurada: La política es **estrictamente de falla cerrada (`fail-closed`)**. Si el servidor de sellado de tiempo falla, responde HTTP != 200 o sufre timeout (> `TSA_TIMEOUT_SEGUNDOS`, default 10s), se aborta la firma inmediatamente lanzando `TsaError`. No hay fallback silencioso.

---

## 6. Matriz de Firmas, Tickets y Niveles de Seguridad (Fase 3)

### Nomenclatura y Roles en Matriz de Firmantes
- Las claves de slot (`ClaveSlot`) deben estar siempre normalizadas en **MAYÚSCULAS** y ajustarse a la expresión regular `^[A-Z0-9_]{1,32}$` (ej: `CONTABILIDAD`, `GERENCIA_GENERAL`, `CHOFER`, `CLIENTE`).
- La tabla `ReporteTipoFirmante` define para cada par `(TipoReporte, ClaveSlot)`:
  - `TipoFirmante`: `'USUARIO'` (operador interno) o `'EXTERNO'` (cliente o tercero receptor).
  - `NivelAutenticacion`:
    - `AAL2`: Re-autenticación web/oficina con contraseña + TOTP de 6 dígitos.
    - `REAUTH_PIN`: Re-autenticación móvil de chofer con PIN numérico de 4 a 6 dígitos procesado con Argon2id.
    - `CAPTURA_EXTERNA`: Firma de cliente capturada en dispositivo táctil bajo custodia del chofer, respaldada por un `FirmaTicket` temporal de 5 minutos emitido por el chofer (`IdUsuarioEmisor`).
  - `GrupoOrden`: Secuencia de aprobación. Slots en grupo 2 solo pueden firmar una vez que todos los slots obligatorios del grupo 1 han firmado.
  - `IdRolesPermitidos`: Array de roles autorizados (`INTEGER[]`).

### Esquema Criptográfico de Tickets (FirmaTicket)
- Los tickets temporales son tokens de 32 bytes en hexadecimal (`secrets.token_hex(32)`).
- La base de datos almacena **únicamente el hash SHA-256** del token (`TokenHash`), imposibilitando la falsificación de tickets desde volcados o lecturas de auditoría.
- Cada ticket está rígidamente vinculado a:
  - `IdReporteFirmable`: Documento exacto.
  - `Sha256Esperado`: Huella digital del PDF en el instante de la solicitud. Si el PDF es firmado por otro actor en el interín o modificado, el hash cambia y el ticket queda automáticamente invalidado.
  - `ClaveSlot`: Slot autorizado.
- **Consumo Atómico:** La validación y consumo se ejecuta con bloqueo pesimista `SELECT ... FOR UPDATE` para evitar ataques de replay o condiciones de carrera en firma paralela.

### Formato de Hashes de Cadena v2 (VersionFormatoHash = 2)
A partir de la Fase 3, la cadena de auditoría inmutable en `FirmaReporteAuditoria` incorpora `Secuencia`, `ClaveSlot` y `TipoFirmante` en el hash:
```text
v2:{IdReporteFirmable}:{Secuencia}:{ClaveSlot}:{TipoFirmante}:{IdUsuario}:{OrdenFirma}:{Sha256Firmado}:{HashPrevio}:{FechaFirma}:{Consentimiento}
```
El verificador CLI (`app/cli/verificar_cadena_firmas.py`) soporta de forma transparente registros legados v1 y nuevos registros v2.

### Integración y Transición Progresiva
- Flag `REQUIRE_STEPUP_GERENCIA` (default `false`): Permite que `/gerencia/firmar-documento` continúe operando con la autenticación existente hasta que el frontend active el modal de re-autenticación con el header `X-Firma-Ticket`.
- Exclusión de planta: Los endpoints y tablas de planta y producción se mantienen protegidos y en modo de solo lectura. Los reportes de inventario de planta son de carácter informativo.

---

## 7. Registro de Reportes, Documentos Firmables, Hoja de Firmas y Piloto (Fase 4)

### Registro Desacoplado de Reportes (`app/Reportes/Registro.py`)
- Mapea de manera extensible cada `TipoReporte` (`FLUJO_CAJA`, `PLANILLA`, `REPORTE_RRHH`, `CIERRE_RUTA`) con su generador funcional, esquema de parámetros Pydantic (`modelo_parametros`), roles autorizados para la emisión (`roles_creadores`), tipo de disposición visual (`layout_tipo`) y módulo ERP.
- **Resolución Dinámica de Slots:** Lee los slots de aprobación vigentes desde `ReporteTipoFirmante` en base de datos. Si no hay firmantes configurados, aborta limpiamente con HTTP 400.

### Extensión de Reportes y Hoja de Firmas (`app/Reportes/reporte.py`)
- **Zero Side-Effects:** La clase base `Reporte` y los 20 endpoints PDF legacy existentes no sufren alteración alguna cuando no se requiere firma digital.
- **Método `con_firmas`:** Agrega una página anexa final (`PageBreak()`) con:
  - Marco institucional y advertencia legal conforme a la Ley N° 164 de Bolivia.
  - Código QR generado 100% en memoria mediante `segno` con enlace directo al validador público (`{VERIFICADOR_URL_BASE}/verificar-firma/{codigo_verificacion}`).
  - Tabla de metadatos con código alfanumérico, portal de verificación y conteo de firmas requeridas.

### Inmutabilidad y Congelamiento de Matriz (`SlotsSnapshot`)
- Columna `JSONB` en `ReporteFirmable`: congela la lista de slots requeridos en el instante de la emisión del documento base.
- Si la matriz de firmantes de la empresa cambia en el futuro, los documentos en curso conservan su secuencia de aprobación original y nunca quedan huérfanos.

### Gestión de Documentos Firmables (`app/Routes/Reportes/DocumentosFirmablesRouter.py`)
- `POST /documentos-firmables`: Valida rol creador y `AlcanceSucursal`, resuelve slots, genera PDF con hoja de firmas, pre-crea campos vacíos pyHanko (`PdfFirmaService.preparar_campos`), calcula SHA-256 inmutable, sube al bucket `reportes-firmados` y persiste en `ReporteFirmable` + `ReporteFirmableVersion`.
- **Compensación de Almacenamiento:** Si la transacción de base de datos falla tras haber subido el PDF a Supabase Storage, se elimina inmediatamente el archivo remoto para prevenir elementos huérfanos.
- `GET /documentos-firmables/tipos`: Expone el catálogo de tipos que el rol llamador puede emitir junto con el JSON Schema de parámetros.
- `GET /documentos-firmables/{id}`: Detalle del documento, estado, slots completados/pendientes con datos del firmante y versiones. Control estricto contra IDOR mediante `AlcanceUsuario.validar_recurso`.
- `GET /documentos-firmables/{id}/pdf`: Descarga del binario PDF en su versión vigente (`application/pdf`).

### Piloto 1 — Flujo de Caja y Tesorería (`FlujoCajaReporteService.py`)
- Reutiliza la consulta SQL optimizada de `ReportesRouter.py`.
- Genera balance de ingresos, egresos, saldo neto y tabla detallada de movimientos.
- Integra hoja de firmas con layout determinista y guarda muestra de prueba en `dev_certs/muestra_flujo_caja.pdf`.

---

## 8. Frontend Web (Fase 6) y Directrices para Fase 7 (Móvil Expo) y Fase 8 (Producción)

### Conclusiones y Decisiones de Fase 6 (Web Astro + React islas)
1. **Proxy Seguro y Encabezados:**
   - Todo tráfico hacia `/api/firma/*`, `/api/mfa/*` y `/api/documentos-firmables/*` se canaliza mediante Astro SSR (`[...path].js`).
   - `proxy-helper.js` extrae la IP real (`x-vercel-forwarded-for` en Vercel, `clientAddress` en entorno local/Node) y reenvía `X-Client-IP` junto con `X-Internal-Secret` / `X-Internal-Proxy-Secret`.
   - Las rutas `/v/[codigo]` y `/verificar` son 100% públicas y están exentas en `src/middleware.js`.
2. **Consentimiento Dinámico:**
   - El texto legal no se incrusta en código; se consume de `GET /api/firma/consentimiento?tipo=...` y el front envía la `version_consentimiento` correspondiente al estampar.
3. **MFA y Generación Local de QR:**
   - La librería `qrcode` genera el canvas/SVG localmente en el navegador, sin consultas a Google Charts ni servicios externos, preservando la privacidad del secreto TOTP RFC 6238.
   - 8 códigos de recuperación de un solo uso son entregados tras confirmar el primer código.

### Directrices Críticas para Fase 7 (App Móvil Expo / React Native)
1. **Flujo de Entrega y Cierre de Ruta Móvil (`CIERRE_RUTA` y `VENTA_ENTREGA`):**
   - El chofer firma utilizando su PIN numérico de 4 a 6 dígitos (`FirmaPinChofer`), que se re-autentica en backend mediante `POST /firma/step-up-movil`.
   - Si 3 intentos consecutivos fallan, el chofer queda bloqueado por timeout de 15 minutos (`StepUpIntento`).
   - El cliente externo firma en la pantalla táctil del móvil (captura SVG/PNG con `react-native-signature-canvas`). La app envía la imagen en Base64 junto con los metadatos requeridos: CI, Nombre, Latitud, Longitud e IdDispositivo al endpoint `POST /documentos-firmables/{id}/firmar-externo`.
   - Si el cliente rehúsa firmar, el chofer registra la negativa formal (`POST /documentos-firmables/{id}/negativa-cliente`), la cual no genera firma en pyHanko pero avanza el slot registrando `IdUsuario=NULL` e `IdUsuarioOperador={chofer_id}`.
2. **Offline-First y Sincronización:**
   - La app debe almacenar temporalmente en SQLite/WatermelonDB los eventos de firma y reintentar la subida al recuperar cobertura de red.

### Directrices Críticas para Fase 8 (Cierre y Despliegue en Producción)
1. **Variables de Entorno en Render (FastAPI):**
   - `INTERNAL_PROXY_SECRET`: Secreto criptográfico de 32+ caracteres compartido exclusivamente con Vercel.
   - `CERTIFICADO_X509_P12_B64` y `CERTIFICADO_X509_PASSWORD`: Certificado digital oficial emitido por entidad acreditada (ADSIB / Digicert).
   - `TSA_URL`: Servidor oficial de sellado de tiempo RFC 3161 con política estricta de falla cerrada (`fail-closed`).
   - `CORS_ALLOWED_ORIGINS`: Lista blanca con los orígenes https de producción.
2. **Variables de Entorno en Vercel (Astro Frontend):**
   - `BACKEND_URL`: URL HTTPS de FastAPI en Render.
   - `INTERNAL_PROXY_SECRET`: Mismo secreto compartido configurado en Render.
3. **Storage Supabase en Producción:**
   - Buckets privados `reportes-firmados` y `firmas-usuarios` con políticas RLS que restrinjan el acceso exclusivamente al rol `service_role`.

