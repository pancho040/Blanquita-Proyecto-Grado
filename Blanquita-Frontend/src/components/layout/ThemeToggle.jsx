import React from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/stores/themeStore";

export default function ThemeToggle() {
  const { esOscuro, alternarTema } = useTheme();

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={alternarTema}
      aria-label={esOscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      title={esOscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      className="relative h-10 w-10 rounded border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#1C96C5] dark:hover:text-[#38BDF8] transition-colors duration-150 cursor-pointer"
    >
      {esOscuro ? (
        <Sun className="h-[1.1rem] w-[1.1rem]" />
      ) : (
        <Moon className="h-[1.1rem] w-[1.1rem]" />
      )}
      <span className="sr-only">{esOscuro ? "Tema claro" : "Tema oscuro"}</span>
    </Button>
  );
}
