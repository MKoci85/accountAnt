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
import { aISO, mesEnCurso } from "@/lib/formato";

export const rangos = [
  { key: "mes", label: "Este mes" },
  { key: "mesAnterior", label: "Mes anterior" },
  { key: "3m", label: "Últimos 3 meses" },
  { key: "6m", label: "Últimos 6 meses" },
  { key: "anio", label: "Este año" },
  { key: "todo", label: "Todo" },
] as const;

type RangoKey = (typeof rangos)[number]["key"];

export function resolverRango(rango: RangoKey): { desde: string; hasta: string } {
  const hoy = new Date();
  const iso = aISO;
  const hasta = iso(hoy);

  switch (rango) {
    case "mes":
      return mesEnCurso(hoy);
    case "mesAnterior":
      return {
        desde: iso(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)),
        hasta: iso(new Date(hoy.getFullYear(), hoy.getMonth(), 0)),
      };
    case "3m":
      return { desde: iso(new Date(hoy.getFullYear(), hoy.getMonth() - 2, 1)), hasta };
    case "6m":
      return { desde: iso(new Date(hoy.getFullYear(), hoy.getMonth() - 5, 1)), hasta };
    case "anio":
      return { desde: iso(new Date(hoy.getFullYear(), 0, 1)), hasta };
    case "todo":
      return { desde: "1900-01-01", hasta };
  }
}

function atajoDe(periodo: { desde: string; hasta: string }) {
  return rangos.find((r) => {
    const { desde, hasta } = resolverRango(r.key);
    return desde === periodo.desde && hasta === periodo.hasta;
  });
}

export function etiquetaPeriodo(periodo: { desde: string; hasta: string }) {
  return atajoDe(periodo)?.label ?? "Personalizado";
}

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
