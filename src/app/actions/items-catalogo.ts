"use server";

import { accion } from "@/lib/acciones-server";
import { db } from "@/db";
import {
  categorias,
  itemsCatalogo,
  itemsAliasTicket,
  itemsSimilaresDescartados,
  gastoItems,
} from "@/db/schema";
import { and, asc, count, eq, inArray, or, sql } from "drizzle-orm";
import {
  agruparItemsSimilares,
  claveItemExacta,
  clavePar,
  paresDe,
  paresHeredados,
} from "@/lib/duplicados";
import { revalidarCatalogos } from "@/lib/revalidacion";
import { normalizarUnidad, type UnidadMedida } from "@/lib/precios-referencia";

export async function listarItemsCatalogo() {
  return db
    .select({
      id: itemsCatalogo.id,
      nombre: itemsCatalogo.nombre,
      marca: itemsCatalogo.marca,
      tamano: itemsCatalogo.tamano,
      descripcion: itemsCatalogo.descripcion,
      categoriaId: itemsCatalogo.categoriaId,
      categoriaNombre: categorias.nombre,
      unidad: itemsCatalogo.unidad,
    })
    .from(itemsCatalogo)
    .innerJoin(categorias, eq(itemsCatalogo.categoriaId, categorias.id))
    .orderBy(asc(itemsCatalogo.nombre));
}

/**
 * Guarda el nombre crudo con el que un ticket nombra a un ítem del catálogo.
 * El nombre visible del ítem es editable ("COCA COLA 1,5 LT RET" pasa a ser
 * "Coca Cola 1.5L") y esa edición rompía el reconocimiento del próximo QR del
 * mismo comercio, que sigue mandando el texto original. Es una tabla y no una
 * columna porque cada comercio abrevia distinto: el mismo producto acumula un
 * alias por ticket que lo nombra de otra forma.
 *
 * El formulario la llama sin esperar ni mirar el resultado: un alias que no se
 * pudo guardar sólo cuesta reconocer esa línea a mano en el próximo escaneo.
 * @returns Nada; un alias ya registrado no es un error.
 */
export const registrarAliasTicket = accion(async (
  itemCatalogoId: number,
  texto: string
) => {
  const limpio = texto.trim();
  if (!limpio) return;
  await db
    .insert(itemsAliasTicket)
    .values({ itemCatalogoId, texto: limpio })
    .onConflictDoNothing();
});

/**
 * Borra el alias que `registrarAliasTicket` aprendió, cuando el usuario deshace
 * la vinculación de esa línea del ticket. Es la operación exactamente inversa:
 * sin esto el próximo escaneo del mismo comercio volvería a reconocer mal la
 * línea, que es justo lo que el usuario acaba de corregir a mano. Como
 * `registrarAliasTicket`, el formulario no espera el resultado.
 */
export const borrarAliasTicket = accion(async (
  itemCatalogoId: number,
  texto: string
) => {
  const limpio = texto.trim();
  if (!limpio) return;
  await db
    .delete(itemsAliasTicket)
    .where(
      and(
        eq(itemsAliasTicket.itemCatalogoId, itemCatalogoId),
        eq(itemsAliasTicket.texto, limpio)
      )
    );
});

/**
 * Rechaza un ítem igual a otro ya existente (mismo nombre, marca y tamaño,
 * según `claveItemExacta`). Compara en JS y no con `lower()` de SQLite porque
 * ése sólo entiende ASCII: la migración 0010 dejó nombres como "TRIGUEñA", y
 * además hay que ignorar tildes y leer el tamaño por su presentación.
 * @param excluirIds ítems que no cuentan como choque (el que se edita, o los
 * que se están combinando).
 */
async function verificarItemNoRepetido(
  datos: { nombre: string; marca: string | null; tamano: string | null },
  excluirIds: number[]
) {
  const clave = claveItemExacta(datos);
  const existentes = await db
    .select({
      id: itemsCatalogo.id,
      nombre: itemsCatalogo.nombre,
      marca: itemsCatalogo.marca,
      tamano: itemsCatalogo.tamano,
    })
    .from(itemsCatalogo);
  const repetido = existentes.find(
    (i) => !excluirIds.includes(i.id) && claveItemExacta(i) === clave
  );
  if (repetido) {
    const detalle = [repetido.marca, repetido.tamano].filter(Boolean).join(" · ");
    throw new Error(
      `Ya existe el ítem "${repetido.nombre}"${detalle ? ` (${detalle})` : ""}`
    );
  }
}

export const crearItemCatalogo = accion(async (datos: {
  nombre: string;
  marca?: string;
  tamano?: string;
  descripcion?: string;
  categoriaId: number;
  unidad?: UnidadMedida;
}) => {
  const nombreLimpio = datos.nombre.trim().toUpperCase();
  if (!nombreLimpio) throw new Error("El nombre del ítem es obligatorio");
  const marca = datos.marca?.trim().toUpperCase() || null;
  const tamano = datos.tamano?.trim().toUpperCase() || null;
  await verificarItemNoRepetido({ nombre: nombreLimpio, marca, tamano }, []);

  const [item] = await db
    .insert(itemsCatalogo)
    .values({
      nombre: nombreLimpio,
      marca,
      tamano,
      descripcion: datos.descripcion?.trim() || null,
      categoriaId: datos.categoriaId,
      unidad: normalizarUnidad(datos.unidad),
    })
    .returning();

  revalidarCatalogos();
  return item;
});

export const editarItemCatalogo = accion(async (
  id: number,
  datos: {
    nombre: string;
    marca?: string;
    tamano?: string;
    descripcion?: string;
    categoriaId: number;
    unidad?: UnidadMedida;
  }
) => {
  const nombreLimpio = datos.nombre.trim().toUpperCase();
  if (!nombreLimpio) throw new Error("El nombre del ítem es obligatorio");
  const marca = datos.marca?.trim().toUpperCase() || null;
  const tamano = datos.tamano?.trim().toUpperCase() || null;
  await verificarItemNoRepetido({ nombre: nombreLimpio, marca, tamano }, [id]);

  const [itemActual] = await db
    .select({ categoriaId: itemsCatalogo.categoriaId })
    .from(itemsCatalogo)
    .where(eq(itemsCatalogo.id, id))
    .limit(1);

  const item = db.transaction((tx) => {
    const [actualizado] = tx
      .update(itemsCatalogo)
      .set({
        nombre: nombreLimpio,
        marca,
        tamano,
        descripcion: datos.descripcion?.trim() || null,
        categoriaId: datos.categoriaId,
        ...(datos.unidad ? { unidad: normalizarUnidad(datos.unidad) } : {}),
      })
      .where(eq(itemsCatalogo.id, id))
      .returning()
      .all();

    if (itemActual && itemActual.categoriaId !== datos.categoriaId) {
      tx.update(gastoItems)
        .set({ categoriaId: datos.categoriaId })
        .where(
          and(
            eq(gastoItems.itemCatalogoId, id),
            eq(gastoItems.categoriaId, itemActual.categoriaId)
          )
        )
        .run();
    }

    return actualizado;
  });

  revalidarCatalogos();
  return item;
});

export const borrarItemCatalogo = accion(async (id: number) => {
  const [enUso] = await db
    .select({ id: gastoItems.id })
    .from(gastoItems)
    .where(eq(gastoItems.itemCatalogoId, id))
    .limit(1);
  if (enUso) {
    throw new Error("No se puede borrar: hay gastos cargados con este ítem");
  }

  await db.delete(itemsCatalogo).where(eq(itemsCatalogo.id, id));
  revalidarCatalogos();
});

/**
 * @returns cuántas líneas de gasto usa cada ítem del catálogo, para decidir
 * cuál conservar al combinar (el más usado suele ser el bueno).
 */
export async function contarComprasPorItem(): Promise<Record<number, number>> {
  const filas = await db
    .select({ itemCatalogoId: gastoItems.itemCatalogoId, compras: count() })
    .from(gastoItems)
    .where(sql`${gastoItems.itemCatalogoId} is not null`)
    .groupBy(gastoItems.itemCatalogoId);
  return Object.fromEntries(filas.map((f) => [f.itemCatalogoId!, f.compras]));
}

/**
 * @returns las claves (`clavePar`) de los pares de ítems que el usuario ya
 * marcó como productos distintos.
 */
export async function listarItemsSimilaresDescartados() {
  const filas = await db
    .select({
      menor: itemsSimilaresDescartados.itemMenorId,
      mayor: itemsSimilaresDescartados.itemMayorId,
    })
    .from(itemsSimilaresDescartados);
  return filas.map((f) => clavePar(f.menor, f.mayor));
}

/**
 * @returns cuántos grupos de ítems parecidos quedan sin revisar, para el
 * aviso del inicio.
 */
export async function contarGruposItemsSimilares() {
  const [items, descartados] = await Promise.all([
    db
      .select({
        id: itemsCatalogo.id,
        nombre: itemsCatalogo.nombre,
        marca: itemsCatalogo.marca,
        tamano: itemsCatalogo.tamano,
      })
      .from(itemsCatalogo),
    listarItemsSimilaresDescartados(),
  ]);
  return agruparItemsSimilares(items, new Set(descartados)).length;
}

/**
 * Registra que los ítems elegidos no son el mismo producto, para que dejen de
 * aparecer como similares entre sí. Se guarda por par: marcar A, B y C
 * descarta A-B, A-C y B-C, pero ninguno de ellos contra un cuarto ítem.
 */
export const descartarItemsSimilares = accion(async (ids: number[]) => {
  const pares = paresDe(ids);
  if (pares.length === 0) {
    throw new Error("Elegí al menos dos ítems");
  }
  await db
    .insert(itemsSimilaresDescartados)
    .values(pares.map(([itemMenorId, itemMayorId]) => ({ itemMenorId, itemMayorId })))
    .onConflictDoNothing();
  revalidarCatalogos();
});

/**
 * Combina ítems del catálogo cargados por duplicado en uno solo. Todo lo que
 * apuntaba a los absorbidos pasa al conservado y los absorbidos se borran de
 * verdad (no hay borrado lógico):
 * - las líneas de gasto cambian de ítem; las que seguían la categoría por
 *   defecto del absorbido pasan a la del conservado, igual que al editar la
 *   categoría de un ítem, y las que tenían una categoría propia la mantienen;
 * - los alias de ticket se mudan, y cada nombre que deja de existir (el de los
 *   absorbidos, y el del conservado si se renombró) queda como alias: es el
 *   texto con el que los tickets venían reconociendo esa línea, y sin él el
 *   próximo escaneo del mismo comercio ya no encontraría el ítem;
 * - los pares descartados como "no son el mismo" contra un absorbido se
 *   heredan, para no volver a ofrecer una combinación ya rechazada.
 * Los sobreprecios ya marcados no se recalculan: juntar historiales sólo
 * puede bajar el precio de referencia, así que ninguna marca existente deja
 * de ser válida, y marcar nuevas pisaría decisiones manuales.
 */
export const combinarItemsCatalogo = accion(async (datos: {
  conservarId: number;
  absorberIds: number[];
  nombre: string;
  marca?: string;
  tamano?: string;
}) => {
  const nombreLimpio = datos.nombre.trim().toUpperCase();
  if (!nombreLimpio) throw new Error("El nombre del ítem es obligatorio");
  const absorberIds = [...new Set(datos.absorberIds)].filter(
    (id) => id !== datos.conservarId
  );
  if (absorberIds.length === 0) {
    throw new Error("Elegí al menos otro ítem para combinar");
  }
  const todosIds = [datos.conservarId, ...absorberIds];
  const marca = datos.marca?.trim().toUpperCase() || null;
  const tamano = datos.tamano?.trim().toUpperCase() || null;
  await verificarItemNoRepetido({ nombre: nombreLimpio, marca, tamano }, todosIds);

  db.transaction((tx) => {
    const originales = tx
      .select()
      .from(itemsCatalogo)
      .where(inArray(itemsCatalogo.id, todosIds))
      .all();
    if (originales.length !== todosIds.length) {
      throw new Error("Alguno de los ítems ya no existe");
    }
    const conservado = originales.find((i) => i.id === datos.conservarId)!;
    const absorbidos = originales.filter((i) => i.id !== datos.conservarId);

    tx.update(itemsCatalogo)
      .set({
        nombre: nombreLimpio,
        marca,
        tamano,
        descripcion:
          conservado.descripcion ??
          absorbidos.find((i) => i.descripcion)?.descripcion ??
          null,
      })
      .where(eq(itemsCatalogo.id, conservado.id))
      .run();

    for (const absorbido of absorbidos) {
      if (absorbido.categoriaId === conservado.categoriaId) continue;
      tx.update(gastoItems)
        .set({ categoriaId: conservado.categoriaId })
        .where(
          and(
            eq(gastoItems.itemCatalogoId, absorbido.id),
            eq(gastoItems.categoriaId, absorbido.categoriaId)
          )
        )
        .run();
    }
    tx.update(gastoItems)
      .set({ itemCatalogoId: conservado.id })
      .where(inArray(gastoItems.itemCatalogoId, absorberIds))
      .run();

    const aliasHeredados = tx
      .select({ texto: itemsAliasTicket.texto })
      .from(itemsAliasTicket)
      .where(inArray(itemsAliasTicket.itemCatalogoId, absorberIds))
      .all()
      .map((a) => a.texto);
    const textos = new Set(
      [...aliasHeredados, ...originales.map((i) => i.nombre)].filter(
        (t) => t.toLowerCase() !== nombreLimpio.toLowerCase()
      )
    );
    if (textos.size > 0) {
      tx.insert(itemsAliasTicket)
        .values([...textos].map((texto) => ({ itemCatalogoId: conservado.id, texto })))
        .onConflictDoNothing()
        .run();
    }

    const heredados = paresHeredados(
      tx
        .select({
          menor: itemsSimilaresDescartados.itemMenorId,
          mayor: itemsSimilaresDescartados.itemMayorId,
        })
        .from(itemsSimilaresDescartados)
        .where(
          or(
            inArray(itemsSimilaresDescartados.itemMenorId, absorberIds),
            inArray(itemsSimilaresDescartados.itemMayorId, absorberIds)
          )
        )
        .all()
        .map((d): [number, number] => [d.menor, d.mayor]),
      absorberIds,
      conservado.id
    ).map(([itemMenorId, itemMayorId]) => ({ itemMenorId, itemMayorId }));
    if (heredados.length > 0) {
      tx.insert(itemsSimilaresDescartados)
        .values(heredados)
        .onConflictDoNothing()
        .run();
    }

    tx.delete(itemsCatalogo).where(inArray(itemsCatalogo.id, absorberIds)).run();
  });

  revalidarCatalogos();
});

export async function buscarItemsCatalogo(query: string) {
  const q = query.trim();
  if (!q) return [];

  const buscado = q.toLowerCase();
  return db
    .select({
      id: itemsCatalogo.id,
      nombre: itemsCatalogo.nombre,
      marca: itemsCatalogo.marca,
      tamano: itemsCatalogo.tamano,
      descripcion: itemsCatalogo.descripcion,
      categoriaId: itemsCatalogo.categoriaId,
      categoriaNombre: categorias.nombre,
      unidad: itemsCatalogo.unidad,
    })
    .from(itemsCatalogo)
    .innerJoin(categorias, eq(itemsCatalogo.categoriaId, categorias.id))
    .where(
      or(
        sql`instr(minusculas(${itemsCatalogo.nombre}), ${buscado}) > 0`,
        sql`instr(minusculas(${itemsCatalogo.marca}), ${buscado}) > 0`,
        sql`instr(minusculas(${itemsCatalogo.descripcion}), ${buscado}) > 0`,
        sql`exists (select 1 from ${itemsAliasTicket} where ${itemsAliasTicket.itemCatalogoId} = ${itemsCatalogo.id} and instr(minusculas(${itemsAliasTicket.texto}), ${buscado}) > 0)`
      )
    )
    .orderBy(asc(itemsCatalogo.nombre))
    .limit(10);
}
