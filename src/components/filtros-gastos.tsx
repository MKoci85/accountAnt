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
import type { GastoResumen } from "@/lib/gastos-server";

/**
 * `personalizado` existe para recibir los links de /reportes con fechas
 * exactas: los otros rangos son ventanas relativas a hoy, y caer en el más
 * parecido mentiría sobre qué período se está viendo.
 */
const rangosFecha = [
  { key: "todas", label: "Todas las fechas", dias: null },
  { key: "7d", label: "Últimos 7 días", dias: 7 },
  { key: "30d", label: "Últimos 30 días", dias: 30 },
  { key: "mes", label: "Este mes", dias: null },
  { key: "personalizado", label: "Período personalizado", dias: null },
] as const;

type RangoFechaKey = (typeof rangosFecha)[number]["key"];

const camposFecha = [
  { key: "gasto", label: "Fecha del gasto" },
  { key: "carga", label: "Fecha de carga" },
] as const;

export type CampoFechaKey = (typeof camposFecha)[number]["key"];

export type FiltrosGastos = {
  busqueda: string;
  /** Id como texto, o `"todas"`. */
  categoriaId: string;
  /** Id como texto, o `"todos"`. */
  emisorId: string;
  rangoFecha: RangoFechaKey;
  campoFecha: CampoFechaKey;
  periodo: { desde: string; hasta: string };
  /**
   * Un ítem exacto del catálogo, sólo para los links de /reportes: buscar su
   * nombre como texto trae también los otros ítems que lo contienen. No tiene
   * menú (serían cientos de opciones); se ve como etiqueta y se quita.
   */
  item: { id: number; nombre: string } | null;
};

/** Los filtros con que abre /gastos, leídos una vez de la URL. */
export function filtrosDesdeURL(params: URLSearchParams): FiltrosGastos {
  const desde = params.get("desde") ?? "";
  const hasta = params.get("hasta") ?? "";
  const itemId = Number(params.get("item"));
  return {
    item:
      Number.isInteger(itemId) && itemId > 0
        ? { id: itemId, nombre: params.get("itemNombre") ?? `Ítem ${itemId}` }
        : null,
    busqueda: params.get("q") ?? "",
    categoriaId: params.get("categoria") ?? "todas",
    emisorId: params.get("emisor") ?? "todos",
    rangoFecha: desde || hasta ? "personalizado" : "todas",
    campoFecha: "gasto",
    periodo: { desde, hasta },
  };
}

function fechaDeFiltro(g: GastoResumen, campo: CampoFechaKey): string | null {
  if (campo === "gasto") return g.fecha;
  return g.creadoEn?.slice(0, 10) ?? null;
}

function fechaEnRango(
  fechaISO: string,
  rango: RangoFechaKey,
  hoy: Date,
  periodo: { desde: string; hasta: string }
) {
  if (rango === "todas") return true;

  if (rango === "personalizado") {
    if (periodo.desde && fechaISO < periodo.desde) return false;
    if (periodo.hasta && fechaISO > periodo.hasta) return false;
    return true;
  }

  const [anio, mes, dia] = fechaISO.split("-").map(Number);
  const fecha = new Date(anio, mes - 1, dia);

  if (rango === "mes") {
    return fecha.getFullYear() === hoy.getFullYear() && fecha.getMonth() === hoy.getMonth();
  }

  const dias = rangosFecha.find((r) => r.key === rango)?.dias ?? null;
  if (dias === null) return true;

  const limite = new Date(hoy);
  limite.setDate(limite.getDate() - dias);
  limite.setHours(0, 0, 0, 0);
  return fecha >= limite;
}

export function filtrarGastos(
  gastos: GastoResumen[],
  filtros: FiltrosGastos,
  hoy: Date
): GastoResumen[] {
  const { categoriaId, emisorId, rangoFecha, campoFecha, periodo } = filtros;
  const q = filtros.busqueda.trim().toLowerCase();
  return gastos.filter((g) => {
    if (categoriaId !== "todas" && !g.categorias.some((c) => String(c.id) === categoriaId)) {
      return false;
    }
    if (emisorId !== "todos" && String(g.emisorId) !== emisorId) return false;
    if (filtros.item && !g.itemsIds.includes(filtros.item.id)) return false;
    const fecha = fechaDeFiltro(g, campoFecha);
    if (fecha === null) {
      if (rangoFecha !== "todas") return false;
    } else if (!fechaEnRango(fecha, rangoFecha, hoy, periodo)) {
      return false;
    }
    if (q) {
      const enComercio = g.emisorNombre.toLowerCase().includes(q);
      const enItems = g.itemsNombres.some((n) => n.toLowerCase().includes(q));
      if (!enComercio && !enItems) return false;
    }
    return true;
  });
}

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
