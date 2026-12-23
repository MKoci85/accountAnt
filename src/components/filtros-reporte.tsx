"use client";

import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function FiltroDropdown({
  etiqueta,
  valor,
  opciones,
  onCambio,
}: {
  etiqueta: string;
  valor: string;
  opciones: { valor: string; label: string }[];
  onCambio: (valor: string) => void;
}) {
  const seleccionada = opciones.find((o) => o.valor === valor);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" className="gap-1.5">
            <span className="text-muted-foreground">{etiqueta}:</span>
            <span>{seleccionada?.label ?? valor}</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
        <DropdownMenuRadioGroup value={valor} onValueChange={onCambio}>
          {opciones.map((o) => (
            <DropdownMenuRadioItem key={o.valor} value={o.valor}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FiltroMultiple({
  etiqueta,
  etiquetaVacio,
  seleccionados,
  opciones,
  onCambio,
}: {
  etiqueta: string;
  etiquetaVacio: string;
  seleccionados: number[];
  opciones: { id: number; nombre: string }[];
  onCambio: (ids: number[]) => void;
}) {
  const resumen =
    seleccionados.length === 0
      ? etiquetaVacio
      : seleccionados.length === 1
        ? (opciones.find((o) => o.id === seleccionados[0])?.nombre ?? etiquetaVacio)
        : `${seleccionados.length} seleccionadas`;

  function alternar(id: number) {
    onCambio(
      seleccionados.includes(id)
        ? seleccionados.filter((s) => s !== id)
        : [...seleccionados, id]
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" className="gap-1.5">
            <span className="text-muted-foreground">{etiqueta}:</span>
            <span>{resumen}</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
        {seleccionados.length > 0 && (
          <>
            <DropdownMenuItem onClick={() => onCambio([])}>
              Limpiar selección
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {opciones.map((o) => (
          <DropdownMenuCheckboxItem
            key={o.id}
            checked={seleccionados.includes(o.id)}
            onCheckedChange={() => alternar(o.id)}
          >
            {o.nombre}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
