import React, { useState } from "react";
import { toast } from "sonner";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ShieldCheck,
  ShieldAlert,
  UploadCloud,
  FileCheck,
  Clock,
  User,
  Award,
  AlertTriangle,
  RotateCcw
} from "lucide-react";
import { verificarPdfPublico } from "@/services/Firma/firmaService";

export default function VerificadorPdfPublico() {
  const [arrastrando, setArrastrando] = useState(false);
  const [archivo, setArchivo] = useState(null);
  const [verificando, setVerificando] = useState(false);
  const [resultado, setResultado] = useState(null);

  function handleDragOver(e) {
    e.preventDefault();
    setArrastrando(true);
  }

  function handleDragLeave() {
    setArrastrando(false);
  }

  function handleDrop(e) {
    e.preventDefault();
    setArrastrando(false);
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      procesarArchivo(files[0]);
    }
  }

  function handleFileChange(e) {
    const files = e.target.files;
    if (files && files.length > 0) {
      procesarArchivo(files[0]);
    }
  }

  function procesarArchivo(file) {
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
        firmas: []
      });
    } finally {
      setVerificando(false);
    }
  }

  function reiniciar() {
    setArchivo(null);
    setResultado(null);
  }

  const todasValidas = resultado && Array.isArray(resultado)
    ? resultado.length > 0 && resultado.every((f) => f.valido && f.intacto)
    : resultado?.firmas?.length > 0 && resultado.firmas.every((f) => f.valido && f.intacto);

  const firmasLista = Array.isArray(resultado) ? resultado : resultado?.firmas || [];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="text-center space-y-2">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 flex items-center justify-center gap-2">
          <ShieldCheck className="w-8 h-8 text-indigo-600" />
          Verificador Criptográfico de Firmas PDF
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
          Comprueba la autenticidad, integridad y validez PAdES de los reportes oficiales emitidos por Papelera Blanquita.
        </p>
      </div>

      {!resultado ? (
        <Card className="border border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="pt-6">
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl p-10 text-center flex flex-col items-center justify-center transition-colors cursor-pointer ${
                arrastrando
                  ? "border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/20"
                  : "border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-900"
              }`}
            >
              <UploadCloud className="w-12 h-12 text-indigo-500 mb-3" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {archivo ? archivo.name : "Arrastra y suelta tu archivo PDF aquí"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {archivo
                  ? `${(archivo.size / 1024).toFixed(1)} KB`
                  : "o haz clic en el botón para explorar tu dispositivo"}
              </p>

              <label className="mt-4 cursor-pointer">
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <span className="inline-flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  Seleccionar Archivo
                </span>
              </label>
            </div>
          </CardContent>

          <CardFooter className="flex justify-end border-t border-slate-100 dark:border-slate-800 pt-4">
            <Button
              onClick={ejecutarVerificacion}
              disabled={!archivo || verificando}
              className="bg-indigo-600 hover:bg-indigo-700 text-white min-w-36"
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
            className={`border shadow-md ${
              todasValidas
                ? "border-emerald-200 bg-emerald-50/40 dark:bg-emerald-950/20 dark:border-emerald-900"
                : "border-red-200 bg-red-50/40 dark:bg-red-950/20 dark:border-red-900"
            }`}
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg flex items-center gap-2">
                  {todasValidas ? (
                    <>
                      <ShieldCheck className="w-6 h-6 text-emerald-600" />
                      <span className="text-emerald-900 dark:text-emerald-300">
                        Documento Auténtico e Íntegro
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-6 h-6 text-red-600" />
                      <span className="text-red-900 dark:text-red-300">
                        Firma Inválida o Documento Alterado
                      </span>
                    </>
                  )}
                </CardTitle>
                <Badge
                  className={
                    todasValidas
                      ? "bg-emerald-600 text-white"
                      : "bg-red-600 text-white"
                  }
                >
                  {todasValidas ? "VÁLIDO PAdES" : "NO CONFIABLE"}
                </Badge>
              </div>
              <CardDescription className="text-xs">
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
                <Card key={idx} className="border border-slate-200 dark:border-slate-800 shadow-sm text-xs">
                  <CardContent className="pt-4 space-y-2">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4 text-indigo-600" />
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {firma.firmante_cn || firma.firmante || "Firmante Autorizado"}
                        </span>
                      </div>
                      <Badge
                        variant={firma.valido && firma.intacto ? "default" : "destructive"}
                        className={firma.valido && firma.intacto ? "bg-emerald-600 text-white" : ""}
                      >
                        {firma.valido && firma.intacto ? "Firma Válida" : "Alterada"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600 dark:text-slate-400">
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Campo:</span>{" "}
                        <span className="font-mono">{firma.nombre_campo || "Signature"}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Cobertura:</span>{" "}
                        <span className="font-mono">{firma.cobertura || "COMPLETA"}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Formato PAdES:</span>{" "}
                        {firma.es_pades ? "Sí (ETSI.CAdES.detached)" : "Básico"}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Sello de Tiempo (TSA):</span>{" "}
                        {firma.tiene_tsa ? "Certificado RFC 3161" : "No incluido"}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <div className="flex justify-center pt-2">
            <Button variant="outline" onClick={reiniciar}>
              <RotateCcw className="w-4 h-4 mr-1.5" />
              Verificar Otro Documento
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
