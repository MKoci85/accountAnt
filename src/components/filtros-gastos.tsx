"use client";

import { ChevronDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatearFechaCorta } from "@/lib/formato";
import type {
  CampoFechaKey,
  FiltrosGastos,
  RangoFechaKey,
} from "@/lib/filtros-gastos";

const rangosFecha: { key: RangoFechaKey; label: string }[] = [
  { key: "todas", label: "Todas las fechas" },
  { key: "7d", label: "Últimos 7 días" },
  { key: "30d", label: "Últimos 30 días" },
  { key: "mes", label: "Este mes" },
  { key: "personalizado", label: "Período personalizado" },
];

const camposFecha: { key: CampoFechaKey; label: string }[] = [
  { key: "gasto", label: "Fecha del gasto" },
  { key: "carga", label: "Fecha de carga" },
];

function MenuFiltro({
  boton,
  valor,
  onCambiar,
  opciones,
}: {
  boton: React.ReactNode;
  valor: string;
  onCambiar: (valor: string) => void;
  opciones: { valor: string; etiqueta: string }[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" className="gap-1.5 text-muted-foreground" />
        }
      >
        {boton}
        <ChevronDown className="h-3.5 w-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={valor} onValueChange={onCambiar}>
          {opciones.map((o) => (
            <DropdownMenuRadioItem key={o.valor} value={o.valor} closeOnClick>
              {o.etiqueta}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Etiquetado({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <>
      {titulo}: <span className="font-semibold text-foreground">{valor}</span>
    </>
  );
}

export function BarraFiltrosGastos({
  filtros,
  onCambiar,
  categorias,
  emisores,
}: {
  filtros: FiltrosGastos;
  onCambiar: (cambios: Partial<FiltrosGastos>) => void;
  categorias: { id: number; nombre: string }[];
  emisores: { id: number; nombre: string }[];
}) {
  const { categoriaId, emisorId, rangoFecha, campoFecha, periodo } = filtros;
  const categoria = categorias.find((c) => String(c.id) === categoriaId);
  const emisor = emisores.find((e) => String(e.id) === emisorId);
  const etiquetaRango =
    rangoFecha === "personalizado" && (periodo.desde || periodo.hasta)
      ? `${periodo.desde ? formatearFechaCorta(periodo.desde) : "inicio"} – ${
          periodo.hasta ? formatearFechaCorta(periodo.hasta) : "hoy"
        }`
      : rangosFecha.find((r) => r.key === rangoFecha)!.label;

  return (
    <Card className="flex-row flex-wrap items-center gap-2.5 px-3.5 py-3.5">
      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Buscar comercio o ítem..."
          className="pl-8"
          value={filtros.busqueda}
          onChange={(e) => onCambiar({ busqueda: e.target.value })}
        />
      </div>

      <MenuFiltro
        boton={<Etiquetado titulo="Categoría" valor={categoria?.nombre ?? "Todas"} />}
        valor={categoriaId}
        onCambiar={(v) => onCambiar({ categoriaId: v })}
        opciones={[
          { valor: "todas", etiqueta: "Todas" },
          ...categorias.map((c) => ({ valor: String(c.id), etiqueta: c.nombre })),
        ]}
      />

      <MenuFiltro
        boton={<Etiquetado titulo="Comercio" valor={emisor?.nombre ?? "Todos"} />}
        valor={emisorId}
        onCambiar={(v) => onCambiar({ emisorId: v })}
        opciones={[
          { valor: "todos", etiqueta: "Todos" },
          ...emisores.map((e) => ({ valor: String(e.id), etiqueta: e.nombre })),
        ]}
      />

      <MenuFiltro
        boton={etiquetaRango}
        valor={rangoFecha}
        onCambiar={(v) => onCambiar({ rangoFecha: v as RangoFechaKey })}
        opciones={rangosFecha.map((r) => ({ valor: r.key, etiqueta: r.label }))}
      />

      <MenuFiltro
        boton={
          <Etiquetado
            titulo="Según"
            valor={campoFecha === "gasto" ? "fecha del gasto" : "fecha de carga"}
          />
        }
        valor={campoFecha}
        onCambiar={(v) => onCambiar({ campoFecha: v as CampoFechaKey })}
        opciones={camposFecha.map((c) => ({ valor: c.key, etiqueta: c.label }))}
      />

      {filtros.item && (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-muted-foreground"
          title="Quitar el filtro por ítem"
          onClick={() => onCambiar({ item: null })}
        >
          <Etiquetado titulo="Ítem" valor={filtros.item.nombre} />
          <X className="h-3.5 w-3.5" />
        </Button>
      )}

      {rangoFecha === "personalizado" && (
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="Desde"
            value={periodo.desde}
            onChange={(e) => onCambiar({ periodo: { ...periodo, desde: e.target.value } })}
            className="h-8 w-[150px] text-[13px]"
          />
          <span className="text-muted-foreground">–</span>
          <Input
            type="date"
            aria-label="Hasta"
            value={periodo.hasta}
            onChange={(e) => onCambiar({ periodo: { ...periodo, hasta: e.target.value } })}
            className="h-8 w-[150px] text-[13px]"
          />
        </div>
      )}
    </Card>
  );
}
