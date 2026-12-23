"use client";

import { desenvolver } from "@/lib/resultado";
import { useState } from "react";
import { Combine, LineChart, Pencil, Plus, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DialogosItem, type PedidoItem } from "@/components/dialogos-item";
import { HistorialPreciosDialog } from "@/components/historial-precios-dialog";
import { ItemsSimilaresDialog } from "@/components/items-similares-dialog";
import { ConfirmarBorradoCatalogo } from "@/components/lista-catalogo";
import { PiePaginacion, usePaginacion } from "@/components/paginacion";
import { borrarItemCatalogo } from "@/app/actions/items-catalogo";
import type { Categoria, ItemCatalogoConCategoria } from "@/db/tipos";

/**
 * La pestaña Ítems de /catalogos. Los grupos de ítems similares los calcula
 * la vista (también los necesita el punto rojo de la pestaña); acá están el
 * botón que los abre y el diálogo para combinarlos.
 */
export function ItemsTab({
  items,
  categorias,
  porPagina,
  onCambiarPorPagina,
  grupos,
  comprasPorItem,
  abrirSimilares,
}: {
  items: ItemCatalogoConCategoria[];
  categorias: Categoria[];
  porPagina: number;
  onCambiarPorPagina: (porPagina: number) => void;
  /** Grupos de ítems que parecen el mismo producto. */
  grupos: ItemCatalogoConCategoria[][];
  comprasPorItem: Record<number, number>;
  /** Llegó con `?similares=1`: el diálogo arranca abierto. */
  abrirSimilares: boolean;
}) {
  const [filtro, setFiltro] = useState("");
  const texto = filtro.trim().toLowerCase();
  const filtrados = texto
    ? items.filter((i) =>
        [i.nombre, i.marca, i.tamano, i.descripcion, i.categoriaNombre]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(texto)
      )
    : items;
  const paginacion = usePaginacion(filtrados, porPagina);

  const [pedido, setPedido] = useState<PedidoItem | null>(null);
  const [historial, setHistorial] = useState<ItemCatalogoConCategoria | null>(
    null
  );
  const [borrando, setBorrando] = useState<ItemCatalogoConCategoria | null>(
    null
  );
  const [similaresOpen, setSimilaresOpen] = useState(abrirSimilares);
  const cantidadGrupos = grupos.length;

  return (
    <Card className="py-0">
      <div className="flex items-center justify-between border-b px-5 py-4">
        <span className="text-sm font-semibold">
          Ítems del catálogo{" "}
          <span className="font-normal text-muted-foreground">
            ({filtrados.length})
          </span>
        </span>
        <div className="flex items-center gap-1.5">
          {cantidadGrupos > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setSimilaresOpen(true)}
            >
              <Combine className="h-3.5 w-3.5" />
              {cantidadGrupos === 1
                ? "1 grupo similar"
                : `${cantidadGrupos} grupos similares`}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => setPedido({ modo: "nuevo", nombre: "" })}
          >
            <Plus className="h-3.5 w-3.5" />
            Nuevo ítem
          </Button>
        </div>
      </div>
      <div className="border-b px-5 py-3">
        <Input
          value={filtro}
          placeholder="Buscar un ítem para ver qué pagaste y dónde"
          className="text-[13px]"
          onChange={(e) => {
            setFiltro(e.target.value);
            paginacion.alPrincipio();
          }}
        />
      </div>
      <div className="divide-y">
        {paginacion.paginaDatos.map((item) => (
          <div key={item.id} className="flex items-center justify-between px-5 py-3">
            <div>
              <div className="text-[13.5px] font-medium">{item.nombre}</div>
              <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                {[item.marca, item.tamano].filter(Boolean).join(" · ")}
              </div>
              {item.descripcion && (
                <div className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground italic">
                  {item.descripcion}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary">{item.categoriaNombre}</Badge>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Historial de precios de ${item.nombre}`}
                title="Historial de precios"
                onClick={() => setHistorial(item)}
              >
                <LineChart className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Editar ${item.nombre}`}
                onClick={() => setPedido({ modo: "editar", item })}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Borrar ${item.nombre}`}
                onClick={() => setBorrando(item)}
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>
        ))}
        {filtrados.length === 0 && (
          <div className="px-5 py-6 text-center text-sm text-muted-foreground">
            {items.length === 0
              ? "Todavía no hay ítems catalogados."
              : "Ningún ítem coincide con la búsqueda."}
          </div>
        )}
      </div>
      <PiePaginacion
        paginacion={paginacion}
        porPagina={porPagina}
        onCambiarPorPagina={onCambiarPorPagina}
      />

      <DialogosItem
        pedido={pedido}
        onCerrar={() => setPedido(null)}
        categorias={categorias}
      />

      <ConfirmarBorradoCatalogo
        registro={borrando}
        sustantivo="ítem"
        onCerrar={() => setBorrando(null)}
        onConfirmar={async (item) => {
          desenvolver(await borrarItemCatalogo(item.id));
        }}
      />

      <ItemsSimilaresDialog
        open={similaresOpen}
        onOpenChange={setSimilaresOpen}
        grupos={grupos}
        comprasPorItem={comprasPorItem}
      />

      <HistorialPreciosDialog
        itemCatalogoId={historial?.id ?? null}
        nombreItem={historial?.nombre ?? ""}
        open={historial !== null}
        onOpenChange={(open) => {
          if (!open) setHistorial(null);
        }}
      />
    </Card>
  );
}
