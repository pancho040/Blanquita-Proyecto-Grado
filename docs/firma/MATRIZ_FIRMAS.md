# Matriz de Firmas Digitales y Niveles de Autenticación
**Sistema ERP Papelera Blanquita (Sucre y Potosí)**  
*Documento de Decisión Arquitectónica y Gobernanza de Firmas (Fase 3)*

---

## 1. Reglas Generales de Nomenclatura y Tipos

1. **Claves de Slot (`ClaveSlot`):**
   - Siempre en MAYÚSCULAS compactas con guiones bajos (`^[A-Z0-9_]{1,32}$`).
   - Nombres deterministas: `GERENCIA_GENERAL`, `CONTABILIDAD`, `SUPERVISOR_LOGISTICA`, `CHOFER`, `CLIENTE`, `OPERADOR_RRHH`, etc.
   - En el PDF, pyHanko mapea cada slot al campo AcroForm `Firma_{ClaveSlot}`.

2. **Niveles de Autenticación (`NivelAutenticacion`):**
   - `AAL2`: Autenticación web corporativa reforzada (Contraseña + MFA TOTP RFC 6238 en Supabase Auth). Requerido para Gerencia, Contabilidad y Supervisión.
   - `REAUTH_PIN`: Autenticación móvil operativa con PIN de 4-6 dígitos hasheado con Argon2id + JWT móvil vigente HS256 (`rol_id=6`). Requerido para choferes/repartidores en campo.
   - `CAPTURA_EXTERNA`: Conformidad de terceros sin cuenta en el ERP (clientes, receptores de mercadería). Captura de rúbrica manuscrita en pantalla táctil con ticket de un solo uso emitido por chofer autenticado (validez 5 minutos).

3. **Grupos de Precedencia (`GrupoOrden`):**
   - **Grupo 1 (Operación y Entrega Inicial):** Firmantes en campo u operativos (`CHOFER`, `CLIENTE`, `OPERADOR_RRHH`).
   - **Grupo 2 (Revisión y Conformidad Técnica):** Responsables de área (`CONTABILIDAD`, `SUPERVISOR_LOGISTICA`).
   - **Grupo 3 (Aprobación Ejecutiva Final):** Autoridad máxima (`GERENCIA_GENERAL`).
   - *Regla:* Un firmante de un grupo superior solo puede estampar su firma cuando todos los slots obligatorios de los grupos precedentes han sido completados válidamente en la cadena criptográfica.

4. **Exclusión de Zona Protegida (Planta de Fabricio):**
   - Los módulos de planta (materia prima, bobinas, recetas, rodela, producción de papel y servilletas) constituyen **ZONA PROTEGIDA** (conforme a `AGENTS.md`).
   - Queda terminantemente prohibido alterar los esquemas o tablas de planta para requerir firmas digitales directas.
   - La integración con planta opera exclusivamente a través del `FabricioLegacyAdapter` para egreso de stock terminado, sin firmas intrusivas en sus 20 endpoints PDF legacy.

5. **Segregación de Funciones y Restricción de Unicidad de Firmante:**
   - En la base de datos, el índice único `uq_firma_auditoria_reporte_usuario_not_null` impone `UNIQUE ("IdReporteFirmable", "IdUsuario")`.
   - **Regla estricta:** Un mismo usuario físico NO puede firmar dos slots de un mismo documento. Si un usuario contara simultáneamente con permisos/roles de Contador (rol 4) y de Gerente (rol 3), el sistema impedirá que complete ambos slots de forma unipersonal. Cada slot requiere obligatoriamente una cuenta de usuario distinta con su respectiva re-autenticación y credenciales independientes.
   - La columna `RequiereAdmin` se mantiene en el esquema por compatibilidad retroactiva, pero no se utiliza operativamente; la gobernanza de acceso a cada slot se define estrictamente mediante el arreglo `IdRolesPermitidos`.

---

## 2. Matriz de Reportes y Firmantes

| TipoReporte | Módulo | Descripción | ClaveSlot | Etiqueta | TipoFirmante | NivelAutenticacion | GrupoOrden | Roles Permitidos | RequiereAdmin | Obligatorio |
|-------------|--------|-------------|-----------|----------|--------------|-------------------|------------|------------------|---------------|-------------|
| **FLUJO_CAJA** | Contabilidad | Reporte consolidado de flujo de caja y tesorería | `CONTABILIDAD` | Contador Responsable | `USUARIO` | `AAL2` | 1 | `[4]` (Contador) | No | Sí |
| **FLUJO_CAJA** | Contabilidad | Reporte consolidado de flujo de caja y tesorería | `GERENCIA_GENERAL` | Gerente General | `USUARIO` | `AAL2` | 2 | `[3]` (Gerente General) | No | Sí |
| **VENTA_ENTREGA** | Logística | Acta de entrega de mercadería en ruta | `CHOFER` | Chofer Repartidor | `USUARIO` | `REAUTH_PIN` | 1 | `[6]` (Repartidor) | No | Sí |
| **VENTA_ENTREGA** | Logística | Acta de entrega de mercadería en ruta | `CLIENTE` | Receptor Conforme | `EXTERNO` | `CAPTURA_EXTERNA` | 1 | `[]` (Sin cuenta ERP) | No | Sí |
| **PLANILLA** | RRHH | Planilla mensual de sueldos y aportes de ley | `CONTABILIDAD` | Contador Elabora | `USUARIO` | `AAL2` | 1 | `[4]` (Contador) | No | Sí |
| **PLANILLA** | RRHH | Planilla mensual de sueldos y aportes de ley | `GERENCIA_GENERAL` | Gerente Aprueba | `USUARIO` | `AAL2` | 2 | `[3]` (Gerente General) | No | Sí |
| **REPORTE_RRHH** | RRHH | Reportes y métricas de personal y asistencia | `CONTABILIDAD` | Contador Elabora | `USUARIO` | `AAL2` | 1 | `[4]` (Contador) | No | Sí |
| **REPORTE_RRHH** | RRHH | Reportes y métricas de personal y asistencia | `GERENCIA_GENERAL` | Gerente Aprueba | `USUARIO` | `AAL2` | 2 | `[3]` (Gerente General) | No | Sí |
| **CIERRE_RUTA** | Logística | Acta de rendición, arqueo y liquidación de ruta | `CHOFER` | Chofer Repartidor | `USUARIO` | `REAUTH_PIN` | 1 | `[6]` (Repartidor) | No | Sí |
| **CIERRE_RUTA** | Logística | Acta de rendición, arqueo y liquidación de ruta | `SUPERVISOR_LOGISTICA` | Supervisor de Logística | `USUARIO` | `AAL2` | 2 | `[5, 3]` (Supervisor / Admin) | No | Sí |
| **CIERRE_RUTA** | Logística | Acta de rendición, arqueo y liquidación de ruta | `CONTABILIDAD` | Contador Liquidador | `USUARIO` | `AAL2` | 3 | `[4]` (Contador) | No | Sí |
| **SOLICITUD_DESPACHO** | Logística | Acta y orden de carga/despacho de camión | `SUPERVISOR_DESPACHO` | Supervisor de Despacho | `USUARIO` | `AAL2` | 1 | `[5, 3]` (Supervisor / Admin) | No | Sí |
| **SOLICITUD_DESPACHO** | Logística | Acta y orden de carga/despacho de camión | `CONTABILIDAD` | Contador Validador | `USUARIO` | `AAL2` | 2 | `[4]` (Contador) | No | Sí |
| **INVENTARIO_BOBINA_PAPEL** | Planta (Informativo) | Reporte histórico de stock de bobinas de papel | `ELABORADO_POR` | Elaborado por | `USUARIO` | `AAL2` | 1 | `[1, 2]` | No | Sí |
| **INVENTARIO_BOBINA_PAPEL** | Planta (Informativo) | Reporte histórico de stock de bobinas de papel | `REVISADO_POR` | Revisado por | `USUARIO` | `AAL2` | 2 | `[4]` | No | Sí |
| **INVENTARIO_BOBINA_PAPEL** | Planta (Informativo) | Reporte histórico de stock de bobinas de papel | `APROBADO_POR` | Aprobado por | `USUARIO` | `AAL2` | 3 | `[3]` | No | Sí |

---

## 3. Pilotos de Implementación

### Piloto 1: `FLUJO_CAJA` (Módulo Contabilidad)
- **Objetivo:** Flujo de aprobación contable-financiera formal entre Contador y Gerencia.
- **Flujo:**
  1. Contador genera la versión PDF del reporte de flujo de caja para un rango de fechas.
  2. Contador se re-autentica vía step-up con contraseña + TOTP (`AAL2`), obteniendo un `FirmaTicket`.
  3. Sistema estampa la firma del Contador en el slot `CONTABILIDAD`.
  4. Gerente General visualiza el reporte pendiente, realiza step-up (`AAL2`) y firma en el slot `GERENCIA_GENERAL`.
  5. El reporte queda formalmente cerrado y con DocMDP sellado.

### Piloto 2: `VENTA_ENTREGA` (Módulo Logística y Reparto Móvil)
- **Objetivo:** Conformidad de recepción física en entrega de mercadería entre Chofer y Cliente en calle.
- **Flujo:**
  1. Chofer finaliza entrega en la app móvil e introduce su PIN de 4-6 dígitos (`REAUTH_PIN`).
  2. Chofer genera ticket temporal (`ticket-cliente`, 5 min) para habilitar el canvas en el dispositivo.
  3. Cliente dibuja su firma en pantalla táctil y confirma sus datos (Nombre, CI).
  4. Backend estampa la firma del Chofer (`CHOFER`) y la rúbrica del Cliente (`CLIENTE` con texto conforme).
  5. El acta PDF de entrega queda sellada con hash SHA-256 e inmutable.

---

## 4. Inventario de Endpoints: PDF Existentes vs JSON

### A. Endpoints PDF Existentes (20 Endpoints Legacy - Conservados al 100%)
- `BobinaPapel/Reporte.py`: 7 endpoints PDF (`/bobina-papel/reporte/...`)
- `BobinaServilleta/Reporte.py`: 7 endpoints PDF (`/bobina-servilleta/reporte/...`)
- `Rodela/Reporte.py`: 6 endpoints PDF (`/rodela/reporte/...`)
- *Estado:* Totalmente funcionales, de solo lectura respecto a planta, sin cambios en contratos.

### B. Endpoints Analíticos JSON Existentes (9 Endpoints Centrales en `ReportesRouter.py`)
1. `GET /reportes/contabilidad/flujo-caja`
2. `GET /reportes/contabilidad/cuentas-cobrar`
3. `GET /reportes/contabilidad/cuentas-pagar`
4. `GET /reportes/contabilidad/notas-venta`
5. `GET /reportes/logistica/desempeno-rutas`
6. `GET /reportes/logistica/cobertura-clientes`
7. `GET /reportes/rrhh/asistencia-puntualidad`
8. `GET /reportes/rrhh/nomina-historica`
9. `GET /reportes/auditoria/actividad-seguridad`
- *Estado:* Devuelven JSON estructurado para tablas y gráficos del frontend. La exportación a PDF firmable se conecta aditivamente a través de las plantillas en `app/Reportes/LayoutFirmas.py` y `ReporteFirmableVersion`.
