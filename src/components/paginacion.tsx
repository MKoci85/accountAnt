"use client";

import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";


/**
 * La página visible de una lista. Vuelve a la primera cuando cambia cuántas
 * se muestran por página o cuando quien la usa llama a `alPrincipio`, por
 * ejemplo al cambiar un filtro.
 */
export function usePaginacion<T>(lista: T[], porPagina: number) {
  const [pagina, setPagina] = useState(1);
  const [porPaginaVisto, setPorPaginaVisto] = useState(porPagina);
  if (porPagina !== porPaginaVisto) {
    setPorPaginaVisto(porPagina);
    setPagina(1);
  }
  const totalPaginas = Math.max(1, Math.ceil(lista.length / porPagina));
  const paginaActual = Math.min(pagina, totalPaginas);
  return {
    paginaActual,
    totalPaginas,
    paginaDatos: lista.slice(
      (paginaActual - 1) * porPagina,
      paginaActual * porPagina
    ),
    total: lista.length,
    setPagina,
    alPrincipio: () => setPagina(1),
  };
}

/** Lo que el pie necesita: lo da `usePaginacion` o una página que pagina en el servidor. */
export type EstadoPaginacion = {
  total: number;
  paginaActual: number;
  totalPaginas: number;
  paginaDatos: readonly unknown[];
  setPagina: (pagina: number) => void;
};

export function PiePaginacion({
  paginacion,
  porPagina,
  onCambiarPorPagina,
  opciones = [5, 10, 20, 50],
  className = "border-t px-5 py-3 text-[12.5px]",
}: {
  paginacion: EstadoPaginacion;
  porPagina: number;
  onCambiarPorPagina: (porPagina: number) => void;
  /** Cuántos por página se pueden elegir. */
  opciones?: readonly number[];
  className?: string;
}) {
  const { total, paginaActual, totalPaginas, paginaDatos, setPagina } =
    paginacion;
  if (total === 0) return null;
  return (
    <div
      className={`flex flex-col items-start gap-3 text-muted-foreground sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <div className="flex items-center gap-3">
        <span>
          Mostrando {paginaDatos.length} de {total}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" className="gap-1.5 text-muted-foreground" />
            }
          >
            Por página: <span className="font-semibold text-foreground">{porPagina}</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={String(porPagina)}
              onValueChange={(v) => onCambiarPorPagina(Number(v))}
            >
              {opciones.map((n) => (
                <DropdownMenuRadioItem key={n} value={String(n)} closeOnClick>
                  {n}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {totalPaginas > 1 && (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-label="Página anterior"
            disabled={paginaActual <= 1}
            onClick={() => setPagina(paginaActual - 1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span>
            Página {paginaActual} de {totalPaginas}
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-label="Página siguiente"
            disabled={paginaActual >= totalPaginas}
            onClick={() => setPagina(paginaActual + 1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
