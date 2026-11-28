import React, { useState } from "react";
import { toast } from "sonner";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FileUploadField, StatusBadge } from "@/components/common";
import {
  ShieldCheck,
  ShieldAlert,
  FileCheck,
  User,
  RotateCcw,
} from "lucide-react";
import { verificarPdfPublico } from "@/services/Firma/firmaService";

export default function VerificadorPdfPublico() {
  const [archivo, setArchivo] = useState(null);
  const [verificando, setVerificando] = useState(false);
  const [resultado, setResultado] = useState(null);

  function procesarArchivo(file) {
    if (!file) {
      setArchivo(null);
      setResultado(null);
      return;
    }
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Por favor selecciona un archivo PDF válido.");
      return;
    }
    setArchivo(file);
    setResultado(null);
  }

  async function ejecutarVerificacion() {
    if (!archivo) return;

    try {
      setVerificando(true);
      const data = await verificarPdfPublico(archivo);
      setResultado(data);
    } catch (err) {
      toast.error(err.message || "Fallo al verificar el documento");
      setResultado({
        integro: false,
        error: err.message || "El documento no pudo ser validado criptográficamente",
        firmas: [],
      });
    } finally {
      setVerificando(false);
    }
  }

  function reiniciar() {
    setArchivo(null);
    setResultado(null);
  }

  const todasValidas =
    resultado && Array.isArray(resultado)
      ? resultado.length > 0 && resultado.every((f) => f.valido && f.intacto)
      : resultado?.firmas?.length > 0 && resultado.firmas.every((f) => f.valido && f.intacto);

  const firmasLista = Array.isArray(resultado) ? resultado : resultado?.firmas || [];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="text-center space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center justify-center gap-2">
          <ShieldCheck className="w-7 h-7 text-[#1C96C5] dark:text-[#38BDF8]" />
          Verificador Criptográfico de Firmas PDF
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
          Comprueba la autenticidad, integridad y validez PAdES de los reportes oficiales emitidos por Papelera Blanquita.
        </p>
      </div>

      {!resultado ? (
        <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
          <CardContent className="pt-6">
            <FileUploadField
              etiqueta="Documento PDF oficial a verificar"
              accept="application/pdf,.pdf"
              archivo={archivo}
              onSeleccionar={procesarArchivo}
              disabled={verificando}
              placeholder="Arrastra y suelta tu archivo PDF aquí o haz clic para explorar"
              ayuda="Se valida la cadena de firmas PAdES y la integridad SHA-256 sin alterar el archivo."
            />
          </CardContent>

          <CardFooter className="flex justify-end border-t border-slate-100 dark:border-slate-800 pt-4">
            <Button
              type="button"
              variant="brand"
              onClick={ejecutarVerificacion}
              disabled={!archivo || verificando}
              className="min-w-36"
            >
              <FileCheck className="w-4 h-4 mr-1.5" />
              {verificando ? "Analizando Criptografía..." : "Verificar Firmas"}
            </Button>
          </CardFooter>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Veredicto General */}
          <Card
            className={`border rounded ${
              todasValidas
                ? "border-[#86EFAC] bg-[#F0FDF4] dark:bg-[#052E16]/50 dark:border-[#166534]"
                : "border-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#450A0A]/50 dark:border-[#991B1B]"
            }`}
          >
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-lg flex items-center gap-2">
                  {todasValidas ? (
                    <>
                      <ShieldCheck className="w-6 h-6 text-[#15803D] dark:text-[#4ADE80]" />
                      <span className="text-emerald-900 dark:text-emerald-200">
                        Documento Auténtico e Íntegro
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-6 h-6 text-[#B91C1C] dark:text-[#F87171]" />
                      <span className="text-red-900 dark:text-rose-200">
                        Firma Inválida o Documento Alterado
                      </span>
                    </>
                  )}
                </CardTitle>
                <StatusBadge
                  estado={todasValidas ? "VERIFICADO" : "RECHAZADO"}
                  variant={todasValidas ? "success" : "danger"}
                  label={todasValidas ? "VÁLIDO PAdES" : "NO CONFIABLE"}
                />
              </div>
              <CardDescription className="text-xs text-slate-700 dark:text-slate-300">
                {todasValidas
                  ? `Se comprobaron exitosamente ${firmasLista.length} firma(s) digital(es). El contenido no ha sido modificado desde su emisión.`
                  : "El archivo ha sufrido modificaciones no autorizadas, contiene firmas rotas o no posee firmas electrónicas válidas de la entidad."}
              </CardDescription>
            </CardHeader>
          </Card>

          {/* Lista de Firmas Encontradas */}
          {firmasLista.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                Firmas Criptográficas Detectadas ({firmasLista.length})
              </h2>

              {firmasLista.map((firma, idx) => (
                <Card
                  key={idx}
                  className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 text-xs"
                >
                  <CardContent className="pt-4 space-y-2">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2 gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <User className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8] shrink-0" />
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {firma.firmante_cn || firma.firmante || "Firmante Autorizado"}
                        </span>
                      </div>
                      <StatusBadge
                        estado={firma.valido && firma.intacto ? "VERIFICADO" : "RECHAZADO"}
                        variant={firma.valido && firma.intacto ? "success" : "danger"}
                        label={firma.valido && firma.intacto ? "Firma Válida" : "Alterada"}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600 dark:text-slate-400">
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Campo:
                        </span>{" "}
                        <span className="font-mono">{firma.nombre_campo || "Signature"}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Cobertura:
                        </span>{" "}
                        <span className="font-mono">{firma.cobertura || "COMPLETA"}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Formato PAdES:
                        </span>{" "}
                        {firma.es_pades ? "Sí (ETSI.CAdES.detached)" : "Básico"}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Sello de Tiempo (TSA):
                        </span>{" "}
                        {firma.tiene_tsa ? "Certificado RFC 3161" : "No incluido"}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <div className="flex justify-center pt-2">
            <Button type="button" variant="outline" onClick={reiniciar}>
              <RotateCcw className="w-4 h-4 mr-1.5" />
              Verificar Otro Documento
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
