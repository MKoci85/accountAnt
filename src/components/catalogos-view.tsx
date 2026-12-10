"use client";

import { useMemo, useState } from "react";
import { CategoriasTab } from "@/components/catalogo-categorias";
import { ItemsTab } from "@/components/catalogo-items";
import { ComerciosTab } from "@/components/catalogo-comercios";
import { ProveedoresTab } from "@/components/catalogo-proveedores";
import { agruparItemsSimilares } from "@/lib/duplicados";
import type { Categoria, Emisor, ItemCatalogoConCategoria, ProveedorCfe } from "@/db/tipos";

const tabs = [
  { key: "categorias", label: "Categorías" },
  { key: "items", label: "Ítems" },
  { key: "emisores", label: "Comercios" },
  { key: "proveedores", label: "Proveedores de CFE" },
] as const;

type TabKey = (typeof tabs)[number]["key"];

/**
 * /catalogos: elige la pestaña. Las listas son las props tal cual llegan del
 * servidor: cada escritura de catálogo revalida /catalogos, y Next manda la
 * página re-renderizada en la misma respuesta de la action, así que no hay
 * copia local que mantener al día. La cantidad por página es una sola para
 * las cuatro pestañas.
 *
 * Las cuatro pestañas quedan montadas y se ocultan: así una búsqueda o una
 * página no se pierden al ir a otra pestaña y volver.
 */
export function CatalogosView({
  categorias,
  items,
  emisores,
  proveedores,
  comprasPorItem,
  similaresDescartados,
  abrirSimilares,
  abrirComercios,
}: {
  categorias: Categoria[];
  items: ItemCatalogoConCategoria[];
  emisores: Emisor[];
  proveedores: ProveedorCfe[];
  comprasPorItem: Record<number, number>;
  similaresDescartados: string[];
  abrirSimilares: boolean;
  abrirComercios: boolean;
}) {
  const [tab, setTab] = useState<TabKey>(
    abrirSimilares ? "items" : abrirComercios ? "emisores" : "categorias"
  );
  const [porPagina, setPorPagina] = useState<number>(10);

  const gruposSimilares = useMemo(() => {
    const porId = new Map(items.map((i) => [i.id, i]));
    return agruparItemsSimilares(items, new Set(similaresDescartados)).map(
      (ids) => ids.map((id) => porId.get(id)!)
    );
  }, [items, similaresDescartados]);

  const paginado = { porPagina, onCambiarPorPagina: setPorPagina };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex gap-1.5 border-b">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-2.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "border-b-2 border-primary text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
            {t.key === "items" && gruposSimilares.length > 0 && (
              <span className="ml-1.5 inline-block h-1.5 w-1.5 -translate-y-0.5 rounded-full bg-destructive" />
            )}
          </button>
        ))}
      </div>

      <div hidden={tab !== "categorias"}>
        <CategoriasTab categorias={categorias} {...paginado} />
      </div>
      <div hidden={tab !== "items"}>
        <ItemsTab
          items={items}
          categorias={categorias}
          {...paginado}
          grupos={gruposSimilares}
          comprasPorItem={comprasPorItem}
          abrirSimilares={abrirSimilares}
        />
      </div>
      <div hidden={tab !== "emisores"}>
        <ComerciosTab emisores={emisores} proveedores={proveedores} {...paginado} />
      </div>
      <div hidden={tab !== "proveedores"}>
        <ProveedoresTab proveedores={proveedores} emisores={emisores} {...paginado} />
      </div>
    </div>
  );
}
