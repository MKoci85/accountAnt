"use client";

import { Card } from "@/components/ui/card";
import { LineaGastoFila } from "@/components/linea-gasto-fila";
import { ComboboxBusqueda } from "@/components/combobox-busqueda";
import { buscarItemsCatalogo } from "@/app/actions/items-catalogo";
import { useBusquedaRemota } from "@/hooks/use-busqueda-remota";
import type { useLineasGasto } from "@/hooks/use-lineas-gasto";
import type { useReferenciasPrecio } from "@/hooks/use-referencias-precio";
import type { LineaGasto } from "@/lib/lineas-gasto";
import type { Categoria, ItemCatalogoConCategoria } from "@/db/tipos";

/**
 * La tarjeta "Ítems" del formulario de gasto: las líneas cargadas y el
 * buscador para agregar otra. El texto del buscador lo guarda el formulario,
 * que lo vacía y le devuelve el foco cada vez que se agrega una línea — con un
 * ticket de veinte ítems, volver a hacer clic en el buscador veinte veces es
 * justo lo que no se puede pedir.
 */
export function ItemsDelGasto({
  lineasGasto,
  precios,
  categorias,
  esEdicion,
  query,
  onQueryChange,
  inputRef,
  onAgregar,
  onAgregarLibre,
  onCrearItem,
  onCrearItemParaLinea,
  onEditarItem,
  onHistorial,
}: {
  lineasGasto: ReturnType<typeof useLineasGasto>;
  precios: ReturnType<typeof useReferenciasPrecio>;
  categorias: Categoria[];
  esEdicion: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onAgregar: (item: ItemCatalogoConCategoria) => void;
  onAgregarLibre: () => void;
  onCrearItem: (nombre: string) => void;
  onCrearItemParaLinea: (linea: LineaGasto) => void;
  onEditarItem: (linea: LineaGasto) => void;
  onHistorial: (linea: LineaGasto) => void;
}) {
  const busqueda = useBusquedaRemota(query, buscarItemsCatalogo);
  const { lineas } = lineasGasto;

  return (
    <Card className="overflow-visible py-0">
      <div className="flex items-center justify-between border-b px-5 py-4">
        <span className="text-sm font-semibold">
          Ítems{" "}
          <span className="font-normal text-muted-foreground">
            ({lineas.length})
          </span>
        </span>
        {precios.error && (
          <span className="text-right text-[12px] text-destructive">
            No se pudieron leer los precios de referencia: el sobreprecio no se
            está marcando.
          </span>
        )}
      </div>

      {lineas.length > 0 && (
        <>
          <div className="hidden grid-cols-[1fr_140px_80px_110px_120px_28px] gap-3 border-b px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground md:grid">
            <div>Ítem</div>
            <div>Categoría</div>
            <div>Cant. / peso</div>
            <div>Precio</div>
            <div>Tipo</div>
            <div />
          </div>

          <div className="divide-y">
            {lineas.map((linea) => (
              <LineaGastoFila
                key={linea.key}
                linea={linea}
                categorias={categorias}
                actualizarLinea={lineasGasto.actualizar}
                quitarLinea={lineasGasto.quitar}
                renombrarLinea={lineasGasto.renombrar}
                resolverLineaProvisoria={lineasGasto.vincular}
                desvincularLinea={lineasGasto.desvincular}
                abrirEdicionItemCatalogo={onEditarItem}
                onCrearItemParaLinea={onCrearItemParaLinea}
                sobreprecioDeLinea={precios.sobreprecioDeLinea}
                ofertaSugeridaDeLinea={precios.ofertaSugeridaDeLinea}
                referenciaDeLinea={precios.referenciaDeLinea}
                abrirHistorial={onHistorial}
                esEdicion={esEdicion}
              />
            ))}
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-2 px-5 py-3.5">
        <ComboboxBusqueda
          id="buscador-item-gasto"
          query={query}
          onQueryChange={onQueryChange}
          resultados={busqueda.resultados}
          claveOpcion={(item) => item.id}
          etiquetaOpcion={(item) =>
            `${item.nombre}${item.marca ? ` · ${item.marca}` : ""}`
          }
          detalleOpcion={(item) => item.categoriaNombre}
          onElegir={onAgregar}
          accionFinal={{
            etiqueta: "+ Crear ítem nuevo",
            onElegir: () => onCrearItem(query.trim()),
          }}
          placeholder="Buscar ítem..."
          inputRef={inputRef}
          className="w-full max-w-sm sm:w-auto sm:flex-1"
          inputClassName="h-8 pl-8 text-[13px] ring-2 ring-ring/40"
          panelClassName="top-9"
        />
        <button
          type="button"
          onClick={onAgregarLibre}
          className="shrink-0 rounded-lg border border-dashed px-3 py-1.5 text-[12.5px] font-medium text-muted-foreground hover:border-solid hover:text-foreground"
        >
          + Agregar sin catálogo
        </button>
        {busqueda.error && (
          <p className="w-full text-xs text-destructive">{busqueda.error}</p>
        )}
      </div>
    </Card>
  );
}
