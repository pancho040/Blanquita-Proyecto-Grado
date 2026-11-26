import os
from typing import Optional
from fastapi import FastAPI, Request, WebSocket, HTTPException, Depends, status
from sqlalchemy.orm import Session
from app.Config.supabase import get_db, engine
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.Routes.Usuario.UsuarioRouter import UsuarioRouter
from app.Routes.Usuario.AuthRouter import AuthRouter

from app.Routes.BobinaPapel.BobinaPapelRouter import BobinaPapelRouter
from app.Routes.BobinaPapel.InventarioRouter import InventarioBobinaPapelRouter
from app.Routes.BobinaPapel.ProduccionRouter import ProduccionBobinaPapelRouter
from app.Routes.BobinaPapel.Reporte import bpReporteRouter


from app.Routes.Rodela.RodelaRouter import RodelaRouter
from app.Routes.Rodela.InventarioRouter import InventarioRodelaRouter
from app.Routes.Rodela.Reporte import RodelaReporteRouter


from app.Routes.Empaque.EmpaqueBobinaRouter import EmpaqueBobinaRouter
from app.Routes.Empaque.EmpaqueBolsaRouter import EmpaqueBolsaRouter


from app.Routes.BobinaServilleta.BobinaServilletaRouter import BobinaServilletaRouter
from app.Routes.BobinaServilleta.ProduccionRouter import ProduccionBobinaServilletaRouter
from app.Routes.BobinaServilleta.InventarioRouter import InventarioBobinaServilletaRouter
from app.Routes.BobinaServilleta.Reporte import bs_ReporteRouter

from app.Routes.InventarioFinal.ProductoFinal import ProductoFinalRouter

from app.Routes.Proveedor.Proveedor import ProveedorRouter

from app.Routes.Qr.InventarioProducto import qrRouter

from app.Routes.Logistica.ClienteRouter import ClienteRouter
from app.Routes.Logistica.RutaRouter import RutaRouter
from app.Routes.Logistica.PrecioRouter import PrecioRouter
from app.Routes.Logistica.ChoferRouter import ChoferRouter
from app.Routes.Logistica.SucursalRouter import SucursalRouter, PlantaRouter
from app.Routes.Logistica.EnvioRouter import EnvioRouter
from app.Routes.Logistica.InventarioComercialRouter import InventarioComercialRouter
from app.Routes.Logistica.SSEStreamRouter import SSERouter

from app.Routes.Contabilidad.TesoreriaRouter import TesoreriaRouter
from app.Routes.Contabilidad.CuentasCobrarRouter import CuentasCobrarRouter
from app.Routes.Contabilidad.CuentasPagarRouter import CuentasPagarRouter
from app.Routes.Contabilidad.ImportacionRouter import ImportacionRouter
from app.Routes.Distribuidor.DistribuidorRouter import DistribuidorRouter
from app.Routes.RRHH.RRHHRouter import RRHHRouter
from app.Routes.Usuario.AuditRouter import AuditRouter
from app.Routes.Reportes.ReportesRouter import ReportesRouter
from app.Routes.Gerencia.GerenciaRouter import router as GerenciaRouter
from app.Routes.Movil.MovilRouter import MovilRouter
from app.Routes.Movil.ChoferMovilRouter import ChoferMovilRouter
from app.Routes.Movil.DocumentosMovilRouter import DocumentosMovilRouter
from app.Routes.Firma.MfaRouter import MfaRouter
from app.Routes.Firma.FirmaRouter import FirmaRouter
from app.Routes.Reportes.DocumentosFirmablesRouter import DocumentosFirmablesRouter

from slowapi.errors import RateLimitExceeded
from slowapi import _rate_limit_exceeded_handler
from app.Auth.Limiter import limiter
from slowapi.middleware import SlowAPIMiddleware
from starlette.middleware.gzip import GZipMiddleware
from app.Auth.Jwt import precargar_jwks
from app.Config.supabase import engine
from sqlalchemy import text



app=FastAPI(debug=True
            ,title="Backend Blanquita"
            ,version="1.0.0"
            ,redirect_slashes=True
            ,docs_url="/documentacion")
ENTORNO = os.getenv("ENTORNO", "desarrollo").lower()
cors_env = os.getenv("CORS_ALLOWED_ORIGINS", "").strip()

if cors_env:
    origins = [o.strip() for o in cors_env.split(",") if o.strip()]
else:
    if ENTORNO in ("produccion", "production"):
        raise RuntimeError(
            "Configuración de seguridad crítica: CORS_ALLOWED_ORIGINS debe estar configurada en producción. "
            "Especifique los dominios permitidos separados por coma en las variables de entorno de Render antes de desplegar."
        )
    origins = [
        "http://localhost:4321",
        "http://localhost:3000",
        "http://localhost:5173",
        "http://localhost:8081",
        "http://127.0.0.1:4321",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:8081",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "X-Idempotency-Key",
        "X-Client-Version",
        "x-client-user-agent",
        "x-request-id",
        "X-Client-IP",
        "X-Internal-Proxy-Secret",
        "X-Firma-Ticket",
        "X-Sucursal-Id",
    ],
    expose_headers=[
        "X-Minimum-Client-Version",
        "X-Cache-Lookup"
    ]
)
app.add_middleware(SlowAPIMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1000)

VERSION_MINIMA_CLIENTE = os.getenv("VERSION_MINIMA_CLIENTE", "1.0.0")

@app.middleware("http")
async def agregar_cabeceras_control_cliente(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Minimum-Client-Version"] = VERSION_MINIMA_CLIENTE
    return response

app.state.limiter = limiter
app.add_exception_handler(
    RateLimitExceeded,
    _rate_limit_exceeded_handler
)

@app.exception_handler(HTTPException)
async def custom_http_exception_handler(request: Request, exc: HTTPException):
    if isinstance(exc.detail, dict):
        contenido = dict(exc.detail)
        if "codigo" not in contenido:
            contenido["codigo"] = "ERROR"
        if "detail" not in contenido:
            contenido["detail"] = contenido.get("mensaje", "")
        return JSONResponse(status_code=exc.status_code, content=contenido, headers=exc.headers)
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "codigo": "ERROR", "mensaje": str(exc.detail)},
        headers=exc.headers
    )

@app.on_event("startup")
def startup_event():
    """Precarga JWKS, calienta el pool de conexiones y reintenta comprobantes pendientes de resubida."""
    try:
        precargar_jwks()
    except Exception:
        pass
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception as e:
        print("[Startup] Error al calentar conexión de base de datos:", e)

    try:
        from app.Services.Common.FileStorageService import FileStorageService
        from app.Config.supabase import SessionLocal
        with SessionLocal() as db_session:
            reintentados = FileStorageService.reintentar_subidas_pendientes(db_session)
            if reintentados > 0:
                print(f"[Startup] Resubidos {reintentados} comprobantes pendientes a Supabase Storage.")
    except Exception as e:
        print("[Startup] Error reintentando subidas pendientes:", e)


@app.on_event("shutdown")
def shutdown_event():
    """Cierra streams SSE activos inmediatamente para evitar bloqueos en --reload o deploys."""
    try:
        from app.Routes.Logistica.SSEStreamRouter import hub_notificaciones
        hub_notificaciones.detener()
    except Exception:
        pass


@app.get("/")
def Servidor():
    return{
        "Servidor":"El servidor dice hola",
        "Documentación en:":" http://127.0.0.1:8000/documentacion"
    }


@app.get("/health", tags=["Salud"])
def health_check():
    """Endpoint liviano sin consulta a BD para monitor de keep-alive (UptimeRobot / cron-job.org)."""
    return {"status": "ok", "app": "Papelera Blanquita ERP"}


@app.websocket("/ws/flota")
@app.websocket("/ws/logistica")
async def ws_flota_root(
    websocket: WebSocket,
    ticket: Optional[str] = None,
    token: Optional[str] = None
):
    """Acceso WebSocket directo para telemetría de flota y eventos de logística en tiempo real."""
    from app.Routes.Logistica.RutaRouter import websocket_flota_endpoint
    await websocket_flota_endpoint(websocket, ticket=ticket, token=token)


# ROUTER MOVIL V1
app.include_router(MovilRouter)
app.include_router(ChoferMovilRouter, prefix="/api/movil/v1")
app.include_router(ChoferMovilRouter, prefix="/movil/v1")
app.include_router(DocumentosMovilRouter, prefix="/api/movil/v1")
app.include_router(DocumentosMovilRouter, prefix="/movil/v1")


#ROUTERS USUARIO
app.include_router(UsuarioRouter)
app.include_router(UsuarioRouter, prefix="/api")
app.include_router(AuthRouter)
app.include_router(AuthRouter, prefix="/api")



#ROUTERS BOBINA PAPEL
app.include_router(BobinaPapelRouter)
app.include_router(InventarioBobinaPapelRouter)
app.include_router(ProduccionBobinaPapelRouter)
app.include_router(bpReporteRouter)


#ROUTERS RODELA
app.include_router(RodelaRouter)
app.include_router(InventarioRodelaRouter)
app.include_router(RodelaReporteRouter)




#ROUTERS BOBINA SERVILLETA
app.include_router(BobinaServilletaRouter)
app.include_router(ProduccionBobinaServilletaRouter)
app.include_router(InventarioBobinaServilletaRouter)
app.include_router(bs_ReporteRouter)


#ROUTERS EMPAQUE BOBINA / BOLSA
app.include_router(EmpaqueBobinaRouter)
app.include_router(EmpaqueBolsaRouter)

#ROUTERS INVENTARIO PRODUCTO FINAL
app.include_router(ProductoFinalRouter)

#ROUTERS PROVEEDOR
app.include_router(ProveedorRouter)

#ROUTERS GENERADORES DE QR
app.include_router(qrRouter)

#ROUTERS LOGISTICA
app.include_router(ClienteRouter)
app.include_router(ClienteRouter, prefix="/api")
app.include_router(RutaRouter)
app.include_router(RutaRouter, prefix="/api")
app.include_router(PrecioRouter)
app.include_router(PrecioRouter, prefix="/api")
app.include_router(ChoferRouter)
app.include_router(ChoferRouter, prefix="/api")
app.include_router(SucursalRouter)
app.include_router(SucursalRouter, prefix="/api")
app.include_router(PlantaRouter)
app.include_router(PlantaRouter, prefix="/api")
app.include_router(EnvioRouter)
app.include_router(EnvioRouter, prefix="/api")
app.include_router(InventarioComercialRouter)
app.include_router(InventarioComercialRouter, prefix="/api")
app.include_router(SSERouter)
app.include_router(SSERouter, prefix="/api")

#ROUTERS CONTABILIDAD Y TESORERIA
app.include_router(TesoreriaRouter)
app.include_router(TesoreriaRouter, prefix="/contabilidad")
app.include_router(TesoreriaRouter, prefix="/api")
app.include_router(CuentasCobrarRouter)
app.include_router(CuentasCobrarRouter, prefix="/contabilidad")
app.include_router(CuentasCobrarRouter, prefix="/api")
app.include_router(CuentasPagarRouter)
app.include_router(CuentasPagarRouter, prefix="/contabilidad")
app.include_router(CuentasPagarRouter, prefix="/api")
app.include_router(ImportacionRouter)
app.include_router(ImportacionRouter, prefix="/contabilidad")
app.include_router(ImportacionRouter, prefix="/api")

#ROUTERS DISTRIBUIDORES MAYORISTAS EXTERNOS
app.include_router(DistribuidorRouter)
app.include_router(DistribuidorRouter, prefix="/api")

#ROUTERS RECURSOS HUMANOS Y BIOMETRICO (SOLO ADMIN)
app.include_router(RRHHRouter)
app.include_router(RRHHRouter, prefix="/api")

#ROUTERS AUDITORÍA TRANSACCIONAL
app.include_router(AuditRouter)
app.include_router(AuditRouter, prefix="/api")

# ROUTERS REPORTES Y ANALÍTICA
app.include_router(ReportesRouter)
app.include_router(ReportesRouter, prefix="/api")

# ROUTERS GERENCIA GENERAL Y PANEL DON OSVALDO
app.include_router(GerenciaRouter)
app.include_router(GerenciaRouter, prefix="/api")

# ROUTERS MFA Y FIRMA DIGITAL
app.include_router(MfaRouter)
app.include_router(MfaRouter, prefix="/api")
app.include_router(FirmaRouter)
app.include_router(FirmaRouter, prefix="/api")
app.include_router(DocumentosFirmablesRouter)
app.include_router(DocumentosFirmablesRouter, prefix="/api")

# ACCESO PÚBLICO RAÍZ PARA VERIFICADOR QR (/v/{codigo})
from app.Routes.Reportes.DocumentosFirmablesRouter import verificador_publico_minimo
@app.get("/v/{codigo_verificacion}", tags=["Verificación Pública de Firmas"])
def ver_documento_publico_raiz(
    codigo_verificacion: str,
    request: Request,
    db: Session = Depends(get_db)
):
    """Acceso público raíz al validador de firmas por código QR (C4)."""
    return verificador_publico_minimo(codigo_verificacion, request, db)

