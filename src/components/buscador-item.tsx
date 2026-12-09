"use client";

import { useId, useState } from "react";
import { ComboboxBusqueda } from "@/components/combobox-busqueda";
import { buscarItemsCatalogo } from "@/app/actions/items-catalogo";
import { useBusquedaRemota } from "@/hooks/use-busqueda-remota";
import type { ItemCatalogoConCategoria } from "@/db/tipos";

export function BuscadorItemLinea({
  onElegido,
  onCrearNuevo,
}: {
  onElegido: (item: ItemCatalogoConCategoria) => void;
  onCrearNuevo: () => void;
}) {
  const [query, setQuery] = useState("");
  const { resultados, error } = useBusquedaRemota(query, buscarItemsCatalogo);
  const id = useId();

  return (
    <>
      <ComboboxBusqueda
        id={`item-linea-${id}`}
        query={query}
        onQueryChange={setQuery}
        resultados={resultados}
        claveOpcion={(item) => item.id}
        etiquetaOpcion={(item) =>
          `${item.nombre}${item.marca ? ` · ${item.marca}` : ""}`
        }
        detalleOpcion={(item) => item.categoriaNombre}
        onElegir={onElegido}
        accionFinal={{ etiqueta: "+ Crear ítem nuevo", onElegir: onCrearNuevo }}
        placeholder="Buscar ítem del catálogo..."
        conIcono={false}
        className="mt-1.5 max-w-xs"
        inputClassName="h-7 text-[12px]"
      />
      {error && <p className="mt-1 text-[11.5px] text-destructive">{error}</p>}
    </>
  );
}
