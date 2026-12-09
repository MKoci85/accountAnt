"use client";

import { useState } from "react";
import { NuevaCategoriaDialog } from "@/components/nueva-categoria-dialog";
import {
  NuevoItemDialog,
  draftItemVacio,
  draftDesdeItem,
  type NuevoItemDraft,
} from "@/components/nuevo-item-dialog";
import type { LineaGasto } from "@/lib/lineas-gasto";
import type { Categoria, ItemCatalogoConCategoria } from "@/db/tipos";

/** Para qué se abre el diálogo de ítem. `paraLinea` es del formulario de gasto. */
export type PedidoItem =
  | { modo: "nuevo"; nombre: string }
  | { modo: "paraLinea"; linea: LineaGasto }
  | { modo: "editar"; item: ItemCatalogoConCategoria };

function draftDe(pedido: PedidoItem): NuevoItemDraft {
  switch (pedido.modo) {
    case "nuevo":
      return { ...draftItemVacio, nombre: pedido.nombre };
    case "paraLinea":
      return {
        ...draftItemVacio,
        nombre: pedido.linea.item.nombre,
        tamano: pedido.linea.item.tamano ?? "",
        categoriaId: pedido.linea.categoriaId > 0 ? pedido.linea.categoriaId : "",
        unidad: pedido.linea.unidad,
      };
    case "editar":
      return draftDesdeItem(pedido.item);
  }
}

/**
 * El alta y la edición de un ítem del catálogo, desde el formulario de gasto y
 * desde /catalogos, con el desvío a crear una categoría que falta: el diálogo
 * de ítem se cierra, se abre el de categoría, y al cerrarlo vuelve el de ítem
 * con lo que ya se había escrito y la categoría nueva elegida.
 */
export function DialogosItem({
  pedido,
  onCerrar,
  categorias,
  onCategoriaCreada,
  onCreado,
  onEditado,
}: {
  /** `null` = cerrado. */
  pedido: PedidoItem | null;
  onCerrar: () => void;
  categorias: Categoria[];
  onCategoriaCreada?: (categoria: Categoria) => void;
  /**
   * @param lineaKey la línea de ticket que el ítem nuevo resuelve, o `null`
   * si se creó desde el buscador.
   */
  onCreado?: (item: ItemCatalogoConCategoria, lineaKey: string | null) => void;
  onEditado?: (item: ItemCatalogoConCategoria) => void;
}) {
  const [draft, setDraft] = useState<NuevoItemDraft>(() =>
    pedido ? draftDe(pedido) : draftItemVacio
  );
  const [enCategoria, setEnCategoria] = useState(false);
  const [pedidoVisto, setPedidoVisto] = useState(pedido);
  if (pedido !== pedidoVisto) {
    setPedidoVisto(pedido);
    if (pedido) {
      setDraft(draftDe(pedido));
      setEnCategoria(false);
    }
  }

  return (
    <>
      <NuevaCategoriaDialog
        open={pedido !== null && enCategoria}
        onOpenChange={(open) => {
          if (!open) setEnCategoria(false);
        }}
        onCreada={(categoria) => {
          onCategoriaCreada?.(categoria);
          setDraft((prev) => ({ ...prev, categoriaId: categoria.id }));
        }}
      />

      <NuevoItemDialog
        open={pedido !== null && !enCategoria}
        onOpenChange={(open) => {
          if (!open) onCerrar();
        }}
        draft={draft}
        onDraftChange={setDraft}
        categorias={categorias}
        itemExistenteId={pedido?.modo === "editar" ? pedido.item.id : null}
        onCategoriaFaltante={() => setEnCategoria(true)}
        onCreado={(item) =>
          onCreado?.(item, pedido?.modo === "paraLinea" ? pedido.linea.key : null)
        }
        onEditado={onEditado}
      />
    </>
  );
}
