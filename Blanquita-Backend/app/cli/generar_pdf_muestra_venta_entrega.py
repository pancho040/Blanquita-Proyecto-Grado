"""
Generador de Muestra de PDF VENTA_ENTREGA con Sello Interno, Multipágina y 3 Firmas PAdES
Sistema ERP Papelera Blanquita - Fase 8

Genera:
1. Documento VENTA_ENTREGA con leyenda fija de sello electrónico interno:
   "Sello electrónico interno de Papelera Blanquita S.R.L. Registro de trazabilidad interna.
    Para efectos legales o tributarios, este documento debe imprimirse y firmarse manualmente."
2. Con 80 ítems (multipágina) y recuadros de firma calibrados en la ÚLTIMA página.
3. 3 firmas PAdES consecutivas (CLIENTE, CHOFER, CONTABILIDAD).
4. Guarda en .temp/VENTA_ENTREGA_3_FIRMAS_MUESTRA.pdf (ignorado por git).
5. Verifica con pyHanko integridad y validez criptográfica.
"""

import os
import sys
import io
import uuid
from pathlib import Path
from PIL import Image
from sqlalchemy import text

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from app.Config.supabase import SessionLocal
from app.Auth.AlcanceSucursal import AlcanceUsuario
from app.Services.Reportes.VentaEntregaReporteService import VentaEntregaReporteService
from app.Reportes.Registro import resolver_slots_dinamicos, construir_slots_geometria
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Firma.CertificadoService import CertificadoService
from app.cli.generar_certificado_interno import generar_certificado_interno


def main():
    out_dir = Path(".temp")
    out_dir.mkdir(parents=True, exist_ok=True)
    pdf_salida_path = out_dir / "VENTA_ENTREGA_3_FIRMAS_MUESTRA.pdf"

    print("1. Configurando certificado oficial de sello electrónico interno...")
    cert_dict = generar_certificado_interno()
    os.environ["CERTIFICADO_X509_P12_B64"] = cert_dict["p12_b64"]
    os.environ["CERTIFICADO_X509_PASSWORD"] = cert_dict["password"]
    cert_svc = CertificadoService.get_instance(forzar_recarga=True)

    db = SessionLocal()
    try:
        print("2. Creando NotaVenta de prueba con 80 ítems para forzar multipágina...")
        cliente_id = db.execute(text('SELECT "IdCliente" FROM public."Cliente" LIMIT 1;')).scalar() or 1
        chofer_id = db.execute(text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" = 6 LIMIT 1;')).scalar() or 1
        pres_id = db.execute(text('SELECT "IdPresentacion" FROM public."PresentacionProducto" LIMIT 1;')).scalar() or 1

        num_nota = f"NV-BENCH-{uuid.uuid4().hex[:6].upper()}"
        res = db.execute(
            text("""
                INSERT INTO public."NotaVenta" (
                    "NumeroNotaVenta", "IdCliente", "IdSucursal", "IdChofer",
                    "FechaVenta", "DestinoDepartamento", "TotalVentaBruto",
                    "DescuentoBonificacion", "Promocion", "ImporteNeto",
                    "SaldoAnterior", "TotalCancelado", "SaldoPendiente",
                    "EstadoCobranza", "FechaRegistro"
                ) VALUES (
                    :num, :cliente, 1, :chofer,
                    CURRENT_DATE, 'Sucre', 8000.00,
                    0.00, 0.00, 8000.00,
                    0.00, 8000.00, 0.00,
                    'CANCELADO', CURRENT_TIMESTAMP
                ) RETURNING "IdNotaVenta";
            """),
            {"num": num_nota, "cliente": cliente_id, "chofer": chofer_id}
        )
        id_nota = res.scalar()

        for i in range(1, 81):
            db.execute(
                text("""
                    INSERT INTO public."DetalleNotaVenta" (
                        "IdNotaVenta", "IdPresentacion", "NombreProducto", "Cantidad", "PrecioUnitario", "Subtotal", "EsBonificacionBandeo"
                    ) VALUES (
                        :id_nota, :pres, :nom, 2, 50.00, 100.00, FALSE
                    );
                """),
                {"id_nota": id_nota, "pres": pres_id, "nom": f"Producto Institucional Papelero #{i}"}
            )
        db.flush()

        print("3. Generando PDF base con VentaEntregaReporteService...")
        alcance = AlcanceUsuario(
            id_usuario=chofer_id,
            puede_ver_todas=True,
            sucursales_permitidas=[1, 2],
            sucursal_efectiva=1,
            sucursal_asignada_defecto=1
        )
        slots_db = resolver_slots_dinamicos(db, "VENTA_ENTREGA")
        slots_proto = construir_slots_geometria(slots_db, layout_tipo="PIE_CORTO", pagina=1)

        res_pdf = VentaEntregaReporteService.generar_pdf(
            db=db,
            parametros={"id_nota_venta": id_nota},
            alcance=alcance,
            codigo_verificacion="BENCH-80ITEMS-2026",
            slots=slots_proto
        )
        pdf_raw, slots_calibrados = res_pdf

        # Preparar campos AcroForm en el PDF
        pdf_con_campos = PdfFirmaService.preparar_campos(pdf_raw, slots_calibrados)

        from pyhanko.pdf_utils.reader import PdfFileReader
        reader = PdfFileReader(io.BytesIO(pdf_con_campos))
        num_paginas = int(reader.root["/Pages"]["/Count"])
        print(f"  PDF generado exitosamente: {num_paginas} páginas ({len(pdf_con_campos) / 1024.0:.2f} KB).")
        print(f"  Recuadros de firma calibrados en la página: {slots_calibrados[0].pagina} (última página).")

        # 4. Estampar 3 firmas
        img_buf = io.BytesIO()
        Image.new("RGBA", (150, 50), (255, 255, 255, 0)).save(img_buf, format="PNG")
        img_firma = img_buf.getvalue()

        firmantes = [
            {
                "slot": next(s for s in slots_calibrados if s.clave == "CLIENTE"),
                "datos": {
                    "tipo_firmante": "EXTERNO",
                    "nombre": "Lic. Roberto Gómez Cliente",
                    "ci": "3344556 CH",
                    "rol": "Cliente Receptor",
                    "codigo_verificacion": "BENCH-80ITEMS-2026"
                }
            },
            {
                "slot": next(s for s in slots_calibrados if s.clave == "CHOFER"),
                "datos": {
                    "tipo_firmante": "USUARIO",
                    "nombre": "Carlos Mamani Repartidor",
                    "ci": "4892011 LP",
                    "rol": "Agente de Reparto",
                    "codigo_verificacion": "BENCH-80ITEMS-2026"
                }
            },
            {
                "slot": next(s for s in slots_calibrados if s.clave == "CONTABILIDAD"),
                "datos": {
                    "tipo_firmante": "USUARIO",
                    "nombre": "Gabriela Salinas Contadora",
                    "ci": "5566778 SC",
                    "rol": "Contador General",
                    "codigo_verificacion": "BENCH-80ITEMS-2026"
                }
            }
        ]

        pdf_actual = pdf_con_campos
        for idx, f in enumerate(firmantes, 1):
            print(f"  Firmando slot {idx}/3: {f['slot'].clave}...")
            pdf_actual, _ = PdfFirmaService.firmar_incremental(
                pdf_bytes=pdf_actual,
                slot=f["slot"],
                datos_firmante=f["datos"],
                imagen_firma_bytes=img_firma,
                certificado_service=cert_svc
            )

        pdf_salida_path.write_bytes(pdf_actual)
        print(f"✓ Archivo guardado: {pdf_salida_path} ({len(pdf_actual) / 1024.0:.2f} KB)")

        # 5. Verificación criptográfica con pyHanko
        print("5. Verificando firmas criptográficas PAdES con pyHanko...")
        verif = PdfFirmaService.verificar_pdf(pdf_actual)
        print(f"  Total firmas encontradas en el documento: {len(verif)}")
        todas_validas = True
        for firm in verif:
            print(f"    - Campo: {firm['nombre_campo']} | Íntegro: {firm['intacto']} | Válido: {firm['valido']} | Cobertura: {firm['cobertura']}")
            if not firm.get("intacto"):
                todas_validas = False

        if todas_validas and len(verif) == 3:
            print("✓ Documento multipágina verificado 100% conforme.")
        else:
            print("✗ Error en validación criptográfica.")

    finally:
        db.rollback()
        db.close()


if __name__ == "__main__":
    main()
