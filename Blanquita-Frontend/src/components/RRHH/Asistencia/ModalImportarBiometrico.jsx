import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { FileUploadField, SelectField } from "@/components/common";
import { toast } from "sonner";
import { ImportarBiometrico } from "@/services/RRHH/RRHHService";
import { 
  Fingerprint, 
  FileText, 
  CheckCircle2, 
  Loader2, 
  Trash2
} from "lucide-react";

export default function ModalImportarBiometrico({ abierto, onCerrar, onImportado }) {
  const [archivoFile, setArchivoFile] = useState(null);
  const [archivoNombre, setArchivoNombre] = useState("");
  const [textoCrudo, setTextoCrudo] = useState("");
  const [dispositivo, setDispositivo] = useState("NGTeco-MB20 (Planta)");
  const [tipoDefecto, setTipoDefecto] = useState("AUTO");
  const [registrosParseados, setRegistrosParseados] = useState([]);
  const [loading, setLoading] = useState(false);
  const [resumen, setResumen] = useState(null);

  const mapearEstadoBiometrico = (rawValor, fallback) => {
    const raw = String(rawValor ?? "").trim().toUpperCase();
    if (!raw) return fallback;
    if (raw === "0" || raw === "3" || raw === "4" || raw === "IN" || raw.includes("ENTRADA")) {
      return "ENTRADA";
    }
    if (raw === "1" || raw === "2" || raw === "5" || raw === "OUT" || raw.includes("SALIDA")) {
      return "SALIDA";
    }
    return fallback;
  };

  const mapearModoVerificacion = (rawValor) => {
    const raw = String(rawValor ?? "").trim();
    if (raw === "1") return "Huella";
    if (raw === "15" || raw === "3") return "Rostro";
    if (raw === "4" || raw === "2") return "Tarjeta RFID";
    if (raw === "0") return "PIN";
    return null;
  };

  // Parser robusto para salidas de Biométricos NGTeco / ZKTeco / Anviz
  // Soporta formato nativo 6 columnas (1_attlog.dat): [ID] \t [FechaHora] \t [DeviceID] \t [InOutState] \t [VerifyMode] \t [WorkCode]
  // y formatos simplificados de 2-3 columnas (CSV/TXT).
  const parsearTextoMarcas = (texto, modoForzado = tipoDefecto) => {
    if (!texto || !texto.trim()) {
      setRegistrosParseados([]);
      return;
    }

    const lineas = texto.split(/\r?\n/);
    const parsed = [];

    for (const linea of lineas) {
      const limpia = linea.trim();
      if (!limpia || limpia.startsWith("#") || limpia.startsWith("//")) continue;
      // Omitir posible cabecera CSV (ej. "ID,FechaHora,Estado" o "UserID\tTimestamp...")
      if (/^(id|userid|ci|codigo|empleado|pin)\b/i.test(limpia)) continue;

      // Intentar dividir por tabulación, coma o punto y coma
      let partes = limpia.split(/\t+|,|;/);
      let separadoPorEspacios = false;
      if (partes.length < 2) {
        partes = limpia.split(/\s+/);
        separadoPorEspacios = true;
      }

      partes = partes.map((p) => p.trim()).filter(Boolean);

      if (partes.length >= 2) {
        let identificador = partes[0];
        let fechaHoraStr = "";
        let tipo = modoForzado;
        let metodoVerificacion = null;

        // Caso A: partes[1] es fecha ("2026-12-15") y partes[2] es hora ("06:05:00")
        if (
          partes.length >= 3 &&
          /^\d{4}-\d{2}-\d{2}$|^\d{2}\/\d{2}\/\d{4}$/.test(partes[1]) &&
          /^\d{2}:\d{2}/.test(partes[2])
        ) {
          fechaHoraStr = `${partes[1]} ${partes[2]}`;
          if (modoForzado === "AUTO") {
            // Si hay >= 6 tokens (separado por espacios de 1_attlog.dat: ID Fecha Hora DeviceID InOutState VerifyMode WorkCode)
            if (partes.length >= 6 && /^\d+$/.test(partes[3]) && /^[0-5]$/.test(partes[4])) {
              tipo = mapearEstadoBiometrico(partes[4], modoForzado);
              metodoVerificacion = mapearModoVerificacion(partes[5]);
            } else if (partes[3]) {
              tipo = mapearEstadoBiometrico(partes[3], modoForzado);
            }
          } else if (partes.length >= 6) {
            metodoVerificacion = mapearModoVerificacion(partes[5]);
          }
        }
        // Caso B: partes[1] ya contiene fecha y hora juntas ("2026-12-15 06:05:00")
        else if (!separadoPorEspacios && (partes[1].includes(" ") || partes[1].includes("T"))) {
          fechaHoraStr = partes[1].replace("T", " ");
          // Formato nativo ZKTeco/NGTeco 1_attlog.dat (5-6 columnas):
          // [0]=ID, [1]=FechaHora, [2]=DeviceID, [3]=InOutState, [4]=VerifyMode, [5]=WorkCode
          if (partes.length >= 5 && /^\d+$/.test(partes[2]) && /^[0-5]$/.test(partes[3])) {
            if (modoForzado === "AUTO") {
              tipo = mapearEstadoBiometrico(partes[3], modoForzado);
            }
            metodoVerificacion = mapearModoVerificacion(partes[4]);
          } else if (partes[2] && modoForzado === "AUTO") {
            tipo = mapearEstadoBiometrico(partes[2], modoForzado);
          }
        }
        // Caso C: fecha en partes[0] e ID en partes[1]
        else if (/^\d{4}-\d{2}-\d{2}/.test(partes[0])) {
          fechaHoraStr = partes[0];
          identificador = partes[1];
        }

        // Normalizar formato de fecha si viene en DD/MM/YYYY
        if (fechaHoraStr) {
          const matchDMY = fechaHoraStr.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(.+)$/);
          if (matchDMY) {
            fechaHoraStr = `${matchDMY[3]}-${matchDMY[2]}-${matchDMY[1]} ${matchDMY[4]}`;
          }

          parsed.push({
            CodigoUsuario: identificador,
            Identificador: identificador,
            FechaHora: fechaHoraStr,
            Estado: tipo,
            Tipo: tipo,
            MetodoVerificacion: metodoVerificacion,
            Dispositivo: dispositivo,
            IdDispositivo: dispositivo,
          });
        }
      }
    }

    setRegistrosParseados(parsed);
  };

  const handleArchivoSeleccionado = (file) => {
    if (!file) {
      setArchivoFile(null);
      setArchivoNombre("");
      return;
    }

    setArchivoFile(file);
    setArchivoNombre(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const contenido = event.target?.result;
      if (typeof contenido === "string") {
        setTextoCrudo(contenido);
        parsearTextoMarcas(contenido);
      }
    };
    reader.readAsText(file);
  };

  const handleTextoChange = (e) => {
    const val = e.target.value;
    setTextoCrudo(val);
    parsearTextoMarcas(val);
  };

  const handleLimpiar = () => {
    setTextoCrudo("");
    setArchivoFile(null);
    setArchivoNombre("");
    setRegistrosParseados([]);
    setResumen(null);
  };

  const handleCargarEjemplo = () => {
    const hoy = new Date().toISOString().split("T")[0];
    // Formato nativo ZKTeco / NGTeco MB20 (1_attlog.dat): ID \t FechaHora \t DeviceID \t InOutState \t VerifyMode \t WorkCode
    const ejemplo =
`8001010\t${hoy} 05:58:30\t1\t0\t1\t0
8003010\t${hoy} 06:18:15\t1\t0\t15\t0
8003050\t${hoy} 07:28:00\t1\t0\t1\t0
5660389\t${hoy} 07:35:10\t1\t0\t4\t0
8001010\t${hoy} 15:02:40\t1\t1\t1\t0
8003010\t${hoy} 16:30:00\t1\t1\t15\t0
8003050\t${hoy} 15:35:12\t1\t1\t1\t0
5660389\t${hoy} 17:00:00\t1\t1\t4\t0`;
    setTextoCrudo(ejemplo);
    setArchivoNombre("1_attlog.dat");
    parsearTextoMarcas(ejemplo);
  };

  const handleImportar = async () => {
    if (registrosParseados.length === 0) {
      toast.error("No se detectaron marcas válidas para importar.");
      return;
    }

    try {
      setLoading(true);
      const res = await ImportarBiometrico(registrosParseados);
      const guardadas = res?.registros_guardados ?? res?.total_procesadas ?? 0;
      const asistencias = res?.asistencias_procesadas ?? guardadas;
      const ignoradas = res?.total_ignoradas ?? 0;
      setResumen({
        ...res,
        registros_guardados: guardadas,
        asistencias_procesadas: asistencias,
        total_ignoradas: ignoradas,
      });
      toast.success(
        `Se importaron ${guardadas} marcas (${asistencias} asistencias actualizadas${ignoradas > 0 ? `, ${ignoradas} ignoradas` : ""}).`
      );
      if (onImportado) onImportado();
      handleLimpiar();
      if (onCerrar) onCerrar();
    } catch (err) {
      console.error(err);
      toast.error(err.message || "Error al procesar archivo biométrico");
    } finally {
      setLoading(false);
    }
  };

  if (!abierto) return null;

  return (
    <Dialog open={abierto} onOpenChange={onCerrar}>
      <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-md rounded">
        <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <DialogTitle className="text-xl font-bold text-slate-800 dark:text-slate-100">
            Importar Marcas de Biométrico NGTeco
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Opciones de terminal y carga */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Terminal Biométrico
              </Label>
              <Input
                value={dispositivo}
                onChange={(e) => setDispositivo(e.target.value)}
                placeholder="Ej. NGTeco MB20 Planta Sucre"
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>
            <SelectField
              etiqueta="Detección de Tipo"
              value={tipoDefecto}
              onValueChange={(val) => {
                setTipoDefecto(val);
                parsearTextoMarcas(textoCrudo, val);
              }}
              selectClassName="h-8 text-xs"
              opciones={[
                { value: "AUTO", label: "Automática" },
                { value: "ENTRADA", label: "Entrada" },
                { value: "SALIDA", label: "Salida" },
              ]}
            />
          </div>

          {/* Selector de archivo canónico */}
          <FileUploadField
            id="fileBiometrico"
            etiqueta="Archivo exportado del reloj biométrico (USB)"
            accept=".dat,.txt,.csv,.log,.tsv"
            archivo={archivoFile || archivoNombre || null}
            onSeleccionar={handleArchivoSeleccionado}
            disabled={loading}
            placeholder="Haz clic o arrastra el archivo exportado (.dat, .txt, .csv, .log)"
            ayuda="Formatos compatibles: .dat, .txt, .csv, .log (NGTeco, ZKTeco, BioTime)"
          />

          {/* Pegar texto o ver ejemplo */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                Contenido crudo o pegar directamente:
              </Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleCargarEjemplo}
                  className="h-6 text-[11px] px-2 text-[#157A9E] hover:text-[#1C96C5] dark:text-[#38BDF8]"
                >
                  Cargar datos de ejemplo
                </Button>
                {textoCrudo && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleLimpiar}
                    className="h-6 text-[11px] px-2 text-rose-600 dark:text-rose-400 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3 mr-1" />
                    Limpiar
                  </Button>
                )}
              </div>
            </div>
            <textarea
              rows={4}
              value={textoCrudo}
              onChange={handleTextoChange}
              placeholder="Pega aquí el contenido del archivo si no deseas subirlo..."
              className="w-full p-2.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[#1C96C5] focus:border-[#1C96C5]"
            />
          </div>

          {/* Previsualización de marcas parseadas */}
          {registrosParseados.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
              <div className="bg-slate-100 dark:bg-slate-800 px-3 py-2 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  {registrosParseados.length} registros listos para procesar
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-400">Mostrando primeros 5</span>
              </div>
              <div className="max-h-40 overflow-x-auto overflow-y-auto text-xs">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">ID / CI</th>
                      <th className="px-3 py-2">Fecha y Hora</th>
                      <th className="px-3 py-2">Tipo Marca</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {registrosParseados.slice(0, 5).map((reg, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60">
                        <td className="px-3 py-2 text-xs font-mono text-slate-600 dark:text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">{reg.Identificador}</td>
                        <td className="px-3 py-2 text-xs font-mono text-slate-600 dark:text-slate-400">{reg.FechaHora}</td>
                        <td className="px-3 py-2 text-xs">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            reg.Tipo === "ENTRADA" 
                              ? "bg-[#F0FDF4] text-[#15803D] dark:bg-[#052E16] dark:text-[#4ADE80]" 
                              : reg.Tipo === "SALIDA"
                              ? "bg-[#F0F9FF] text-[#0369A1] dark:bg-[#082F49] dark:text-[#38BDF8]"
                              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}>
                            {reg.Tipo}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Resultado de la última importación */}
          {resumen && (
            <div className="p-3 bg-[#F0FDF4] dark:bg-[#052E16]/50 border border-[#86EFAC] dark:border-[#166534] rounded text-xs space-y-1">
              <p className="font-semibold text-[#15803D] dark:text-[#4ADE80] flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                ¡Importación completada con éxito!
              </p>
              <p className="text-emerald-800 dark:text-emerald-300">
                Marcaciones guardadas en BD: <strong>{resumen.registros_guardados || 0}</strong> | Asistencias diarias recalculadas: <strong>{resumen.asistencias_procesadas || 0}</strong>
                {(resumen.total_ignoradas || 0) > 0 && (
                  <span className="text-amber-700 dark:text-amber-300">
                    {" "}| Ignoradas (CI no encontrado): <strong>{resumen.total_ignoradas}</strong>
                  </span>
                )}
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={onCerrar}
            disabled={loading}
            className="text-xs"
          >
            Cerrar
          </Button>

          <Button
            type="button"
            variant="brand"
            onClick={handleImportar}
            disabled={loading || registrosParseados.length === 0}
            className="text-xs font-medium px-4 h-8 rounded flex items-center gap-1.5"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Procesando marcas...
              </>
            ) : (
              <>
                <Fingerprint className="h-4 w-4" />
                Procesar e Importar {registrosParseados.length > 0 && `(${registrosParseados.length})`}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
