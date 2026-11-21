# Blanquita Backend — Sistema ERP Papelera Blanquita

Backend modular de alta concurrencia desarrollado con FastAPI, SQLAlchemy 2.0 y PostgreSQL (Supabase).

## Variables de Entorno Críticas

Antes de desplegar en Render u otro proveedor, asegúrese de tener configuradas las siguientes variables:

### 1. CORS (`CORS_ALLOWED_ORIGINS`)
- **Propósito:** Lista de orígenes HTTP/HTTPS permitidos separados por comas para navegadores web.
- **Advertencia Crítica:** En entorno de producción (`ENTORNO=produccion`), el servidor FastAPI **abortará el arranque (startup failure)** si esta variable no está explícitamente configurada. Debe cargarse en el panel de Render ANTES de desplegar.
- **Ejemplo Dev:** `http://localhost:4321,http://localhost:3000,http://localhost:5173,http://localhost:8081`
- **Ejemplo Prod:** `https://blanquita-proyecto-grado.vercel.app`

### 2. Secreto de Proxy Confiable (`INTERNAL_PROXY_SECRET`)
- **Propósito:** Secreto criptográfico compartido entre el frontend (Astro en Vercel) y el backend (FastAPI en Render).
- **Mecanismo:** El proxy SSR de Astro inyecta la cabecera `X-Client-IP` junto con `X-Internal-Proxy-Secret`. El backend valida el secreto en tiempo constante (`secrets.compare_digest`). Si coincide, adopta `X-Client-IP` como la IP real del usuario para auditoría y rate limiting. Si no coincide o falta, recurre de forma segura a `X-Forwarded-For` de Render.
- **Configuración:** Debe generarse un string aleatorio de alta entropía y colocarse exactamente igual en las variables de entorno de Vercel y Render.

### 3. Almacenamiento de Rate Limiting (`RATE_LIMIT_STORAGE_URI`)
- **Propósito:** URI de almacenamiento para el limitador de peticiones (SlowAPI / Limits).
- **Valor por Defecto:** `memory://` (almacenamiento en memoria volátil de proceso).
- **Limitación en Memoria con Múltiples Workers o Réplicas:**
  - `memory://` mantiene los contadores de peticiones en la memoria RAM del proceso individual de Python.
  - Si se ejecuta Uvicorn/Gunicorn con múltiples workers (`--workers 4`) o múltiples réplicas/instancias en Render, cada proceso tendrá su propio contador independiente. Un usuario podría realizar hasta $N \times \text{límite}$ peticiones antes de ser bloqueado.
  - Para entornos de producción multi-proceso o multi-réplica, se debe configurar una instancia de Redis centralizada: `redis://default:[PASSWORD]@[HOST]:[PORT]/0`.

### 4. Step-Up Gerencial (`REQUIRE_STEPUP_GERENCIA`)
- **Propósito:** Bandera condicional (feature flag) para exigir re-autenticación y MFA TOTP (nivel `aal2`) en la firma gerencial de documentos.
- **Valor por Defecto:** `false` (mantiene retrocompatibilidad funcional con la firma ejecutiva existente).

---

## Ejecución y Pruebas

```bash
# Activar entorno virtual
.\.venv\Scripts\Activate.ps1

# Ejecutar suite de pruebas
pytest -v

# Ejecutar verificación de zona protegida
python docs/scripts/verificar_zona_protegida.py
```
