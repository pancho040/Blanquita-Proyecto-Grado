import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { aplicarTema, guardarYAplicarTema, resolverTemaEfectivo } from "@/lib/theme";

export default function ThemeToggle() {
  const [tema, setTema] = useState("light");

  useEffect(() => {
    const inicial = resolverTemaEfectivo();
    aplicarTema(inicial);
    setTema(inicial);
  }, []);

  const alternarTema = () => {
    const siguiente = tema === "dark" ? "light" : "dark";
    const aplicado = guardarYAplicarTema(siguiente);
    setTema(aplicado);
  };

  const esOscuro = tema === "dark";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={alternarTema}
      aria-label={esOscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      title={esOscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      className="relative h-9 w-9 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shadow-2xs"
    >
      {esOscuro ? (
        <Sun className="h-[1.15rem] w-[1.15rem]" />
      ) : (
        <Moon className="h-[1.15rem] w-[1.15rem]" />
      )}
      <span className="sr-only">{esOscuro ? "Tema claro" : "Tema oscuro"}</span>
    </Button>
  );
}
