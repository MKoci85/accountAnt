"use client";

import { desenvolver } from "@/lib/resultado";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NuevaCategoriaDialog } from "@/components/nueva-categoria-dialog";
import { ConfirmarBorradoCatalogo } from "@/components/lista-catalogo";
import { PiePaginacion, usePaginacion } from "@/components/paginacion";
import { borrarCategoria } from "@/app/actions/categorias";
import type { Categoria } from "@/db/tipos";

export function CategoriasTab({
  categorias,
  porPagina,
  onCambiarPorPagina,
}: {
  categorias: Categoria[];
  porPagina: number;
  onCambiarPorPagina: (porPagina: number) => void;
}) {
  const paginacion = usePaginacion(categorias, porPagina);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editando, setEditando] = useState<Categoria | null>(null);
  const [borrando, setBorrando] = useState<Categoria | null>(null);

  function abrir(categoria: Categoria | null) {
    setEditando(categoria);
    setDialogOpen(true);
  }

  return (
    <Card className="py-0">
      <div className="flex items-center justify-between border-b px-5 py-4">
        <span className="text-sm font-semibold">
          Categorías{" "}
          <span className="font-normal text-muted-foreground">
            ({categorias.length})
          </span>
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5"
          onClick={() => abrir(null)}
        >
          <Plus className="h-3.5 w-3.5" />
          Nueva categoría
        </Button>
      </div>
      <div className="divide-y">
        {paginacion.paginaDatos.map((c) => (
          <div key={c.id} className="flex items-center justify-between px-5 py-3">
            <div className="flex items-center gap-2">
              {c.color && (
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-foreground/10"
                  style={{ backgroundColor: c.color }}
                />
              )}
              <div>
                <div className="flex items-center gap-1.5 text-[13.5px] font-medium">
                  {c.nombre}
                  {c.esServicio && (
                    <Badge variant="secondary" className="text-[10px]">
                      Servicio
                    </Badge>
                  )}
                </div>
                {c.descripcion && (
                  <div className="mt-0.5 line-clamp-1 text-[11.5px] text-muted-foreground">
                    {c.descripcion}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Editar ${c.nombre}`}
                onClick={() => abrir(c)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Borrar ${c.nombre}`}
                onClick={() => setBorrando(c)}
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>
        ))}
        {categorias.length === 0 && (
          <div className="px-5 py-6 text-center text-sm text-muted-foreground">
            Todavía no hay categorías.
          </div>
        )}
      </div>
      <PiePaginacion
        paginacion={paginacion}
        porPagina={porPagina}
        onCambiarPorPagina={onCambiarPorPagina}
      />

      <NuevaCategoriaDialog
        key={`categoria-${editando?.id ?? "nueva"}`}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        categoriaExistente={editando}
      />

      <ConfirmarBorradoCatalogo
        registro={borrando}
        sustantivo="categoría"
        onCerrar={() => setBorrando(null)}
        onConfirmar={async (categoria) => {
          desenvolver(await borrarCategoria(categoria.id));
        }}
      />
    </Card>
  );
}
