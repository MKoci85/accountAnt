"use server";

import { accion, esRepetido } from "@/lib/acciones-server";
import { db } from "@/db";
import { categorias, itemsCatalogo, gastoItems, gastosFijos } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import { revalidarCatalogos } from "@/lib/revalidacion";
import { normalizarTextoComparable } from "@/lib/duplicados";

export async function listarCategorias() {
  return db.select().from(categorias).orderBy(asc(categorias.nombre));
}

/**
 * Rechaza un nombre que ya usa otra categoría comparando sin mayúsculas,
 * tildes ni signos, como comercios e ítems. El `UNIQUE` de la base es exacto
 * y dejaba crear "almacen" junto a "Almacén".
 * @param idExcluido la categoría que se está editando, que no choca consigo misma.
 */
async function verificarCategoriaLibre(nombre: string, idExcluido?: number) {
  const buscado = normalizarTextoComparable(nombre);
  const todas = await db
    .select({ id: categorias.id, nombre: categorias.nombre })
    .from(categorias);
  const repetida = todas.find(
    (c) => c.id !== idExcluido && normalizarTextoComparable(c.nombre) === buscado
  );
  if (repetida) {
    throw new Error(`Ya existe una categoría llamada "${repetida.nombre}"`);
  }
}

export const crearCategoria = accion(async (datos: {
  nombre: string;
  color?: string;
  descripcion?: string;
  esServicio?: boolean;
}) => {
  const nombreLimpio = datos.nombre.trim();
  if (!nombreLimpio) throw new Error("El nombre de la categoría es obligatorio");
  await verificarCategoriaLibre(nombreLimpio);

  try {
    const [categoria] = await db
      .insert(categorias)
      .values({
        nombre: nombreLimpio,
        color: datos.color?.trim() || null,
        descripcion: datos.descripcion?.trim() || null,
        esServicio: datos.esServicio ?? false,
      })
      .returning();

    revalidarCatalogos();
    return categoria;
  } catch (e) {
    if (esRepetido(e)) {
      throw new Error(`Ya existe una categoría llamada "${nombreLimpio}"`);
    }
    throw e;
  }
});

export const editarCategoria = accion(async (
  id: number,
  datos: {
    nombre: string;
    color?: string;
    descripcion?: string;
    esServicio?: boolean;
  }
) => {
  const nombreLimpio = datos.nombre.trim();
  if (!nombreLimpio) throw new Error("El nombre de la categoría es obligatorio");
  await verificarCategoriaLibre(nombreLimpio, id);

  try {
    const [categoria] = await db
      .update(categorias)
      .set({
        nombre: nombreLimpio,
        color: datos.color?.trim() || null,
        descripcion: datos.descripcion?.trim() || null,
        esServicio: datos.esServicio ?? false,
      })
      .where(eq(categorias.id, id))
      .returning();

    revalidarCatalogos();
    return categoria;
  } catch (e) {
    if (esRepetido(e)) {
      throw new Error(`Ya existe una categoría llamada "${nombreLimpio}"`);
    }
    throw e;
  }
});

export const borrarCategoria = accion(async (id: number) => {
  const [enItems] = await db
    .select({ id: itemsCatalogo.id })
    .from(itemsCatalogo)
    .where(eq(itemsCatalogo.categoriaId, id))
    .limit(1);
  if (enItems) {
    throw new Error(
      "No se puede borrar: hay ítems del catálogo que usan esta categoría"
    );
  }

  const [enGastoItems] = await db
    .select({ id: gastoItems.id })
    .from(gastoItems)
    .where(eq(gastoItems.categoriaId, id))
    .limit(1);
  if (enGastoItems) {
    throw new Error(
      "No se puede borrar: hay gastos cargados con esta categoría"
    );
  }

  const [enGastosFijos] = await db
    .select({ nombre: gastosFijos.nombre })
    .from(gastosFijos)
    .where(eq(gastosFijos.categoriaId, id))
    .limit(1);
  if (enGastosFijos) {
    throw new Error(
      `No se puede borrar: la usa el gasto fijo "${enGastosFijos.nombre}"`
    );
  }

  await db.delete(categorias).where(eq(categorias.id, id));
  revalidarCatalogos();
});
