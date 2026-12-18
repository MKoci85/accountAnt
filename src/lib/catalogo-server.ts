import "server-only";

import { db } from "@/db";
import {
  categorias,
  emisores,
  proveedoresCfe,
  itemsCatalogo,
  itemsAliasTicket,
} from "@/db/schema";
import { and, asc, eq, like, ne, sql } from "drizzle-orm";
import { buscarProcesador } from "@/lib/procesadores";
import { normalizarTextoComparable } from "@/lib/duplicados";
import type { Emisor } from "@/db/tipos";

/**
 * Sugiere una categoría a partir de un texto libre, buscando palabra por
 * palabra contra la descripción de cada categoría.
 * @param texto Texto a analizar (p. ej. una línea de ticket).
 * @returns La categoría sugerida, o null si ninguna coincide.
 */
export async function sugerirCategoriaPorTexto(texto: string) {
  const palabras = texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 3);
  if (palabras.length === 0) return null;

  const conDescripcion = await db
    .select()
    .from(categorias)
    .where(sql`${categorias.descripcion} is not null`);

  for (const categoria of conDescripcion) {
    const descripcionNormalizada = (categoria.descripcion ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "");
    const coincide = palabras.some((palabra) =>
      new RegExp(`\\b${palabra}\\b`).test(descripcionNormalizada)
    );
    if (coincide) return categoria;
  }

  return null;
}

/**
 * Busca un ítem de catálogo por nombre exacto (case-insensitive), por alias de
 * ticket o, si no hay match, por coincidencia de substring contra su
 * descripción.
 * @param nombre Nombre a buscar.
 * @returns El ítem con su categoría y el texto del alias por el que se lo
 * reconoció (null si no fue por alias), o null si no hay match.
 */
export async function buscarItemPorNombreExacto(nombre: string) {
  const seleccion = {
    id: itemsCatalogo.id,
    nombre: itemsCatalogo.nombre,
    marca: itemsCatalogo.marca,
    tamano: itemsCatalogo.tamano,
    descripcion: itemsCatalogo.descripcion,
    categoriaId: itemsCatalogo.categoriaId,
    categoriaNombre: categorias.nombre,
    unidad: itemsCatalogo.unidad,
  };

  const [porNombre] = await db
    .select(seleccion)
    .from(itemsCatalogo)
    .innerJoin(categorias, eq(itemsCatalogo.categoriaId, categorias.id))
    .where(sql`minusculas(${itemsCatalogo.nombre}) = ${nombre.toLowerCase()}`)
    .limit(1);
  if (porNombre) return { item: porNombre, alias: null };

  const [porAlias] = await db
    .select({ ...seleccion, alias: itemsAliasTicket.texto })
    .from(itemsCatalogo)
    .innerJoin(categorias, eq(itemsCatalogo.categoriaId, categorias.id))
    .innerJoin(
      itemsAliasTicket,
      eq(itemsAliasTicket.itemCatalogoId, itemsCatalogo.id)
    )
    .where(sql`minusculas(${itemsAliasTicket.texto}) = ${nombre.toLowerCase()}`)
    .limit(1);
  if (porAlias) {
    const { alias, ...item } = porAlias;
    return { item, alias };
  }

  const [porDescripcion] = await db
    .select(seleccion)
    .from(itemsCatalogo)
    .innerJoin(categorias, eq(itemsCatalogo.categoriaId, categorias.id))
    .where(
      sql`${itemsCatalogo.descripcion} is not null and (
        instr(lower(${itemsCatalogo.descripcion}), lower(${nombre})) > 0
        or instr(lower(${nombre}), lower(${itemsCatalogo.descripcion})) > 0
      )`
    )
    .limit(1);
  return porDescripcion ? { item: porDescripcion, alias: null } : null;
}

/**
 * Los proveedores marcados para probar con un comprobante cuyo emisor no
 * tiene proveedor mapeado. Sólo los de formato con consulta implementada: uno
 * sin implementar contestaría siempre que no.
 */
export async function listarProveedoresParaProbar() {
  const marcados = await db
    .select()
    .from(proveedoresCfe)
    .where(eq(proveedoresCfe.probarSinMapeo, true))
    .orderBy(asc(proveedoresCfe.nombre));
  return marcados.filter((p) => buscarProcesador(p.formato)?.soportado);
}

export async function buscarEmisores(query: string) {
  const q = query.trim();
  if (!q) return [];

  return db
    .select()
    .from(emisores)
    .where(and(like(emisores.nombre, `%${q}%`), eq(emisores.esGenerico, false)))
    .orderBy(asc(emisores.nombre))
    .limit(10);
}

export function normalizarRuc(ruc: string) {
  return ruc.replace(/\D/g, "");
}

export async function verificarRucLibre(ruc: string, idExcluido?: number) {
  const condicion =
    idExcluido === undefined
      ? eq(emisores.ruc, ruc)
      : and(eq(emisores.ruc, ruc), ne(emisores.id, idExcluido));

  const [duenio] = await db
    .select({ nombre: emisores.nombre })
    .from(emisores)
    .where(condicion)
    .limit(1);

  if (duenio) {
    throw new Error(
      `El RUC "${ruc}" ya pertenece al comercio "${duenio.nombre}".`
    );
  }
}

/**
 * El comercio que ya usa ese nombre, con la misma comparación que
 * `verificarNombreLibre`.
 * @param idExcluido el comercio que se está editando, que no choca consigo mismo.
 * @returns el comercio que lo usa, o null si el nombre está libre.
 */
async function comercioConNombre(nombre: string, idExcluido?: number) {
  const buscado = normalizarTextoComparable(nombre);
  const todos = await db
    .select({ id: emisores.id, nombre: emisores.nombre })
    .from(emisores);
  return (
    todos.find(
      (e) => e.id !== idExcluido && normalizarTextoComparable(e.nombre) === buscado
    ) ?? null
  );
}

/**
 * Rechaza un nombre que ya usa otro comercio. `emisores.nombre` no tiene
 * `UNIQUE` (el que crea un QR o un estado de cuenta toma el nombre tal cual
 * llega), así que sin esto un alta a mano dejaba un duplicado en silencio.
 * Compara sin mayúsculas, tildes ni signos, en JS: `LOWER()` de SQLite no
 * toca las tildes.
 */
export async function verificarNombreLibre(nombre: string, idExcluido?: number) {
  const repetido = await comercioConNombre(nombre, idExcluido);
  if (repetido) {
    throw new Error(
      idExcluido === undefined
        ? `Ya existe un comercio llamado "${repetido.nombre}": elegilo de la lista en vez de crear otro.`
        : `Ya existe otro comercio llamado "${repetido.nombre}". Si son el mismo, fusionalos desde la lista de comercios en vez de renombrar este.`
    );
  }
}

export async function obtenerEmisorPorRuc(ruc: string) {
  const [emisor] = await db
    .select()
    .from(emisores)
    .where(eq(emisores.ruc, normalizarRuc(ruc)))
    .limit(1);
  return emisor ?? null;
}

/**
 * @returns El emisor junto con nombre, URL de consulta y formato de su proveedor de CFE.
 */
export async function obtenerEmisorConProveedor(id: number) {
  const [fila] = await db
    .select({
      emisor: emisores,
      proveedorNombre: proveedoresCfe.nombre,
      urlConsulta: proveedoresCfe.urlConsulta,
      formato: proveedoresCfe.formato,
    })
    .from(emisores)
    .leftJoin(proveedoresCfe, eq(emisores.proveedorCfeId, proveedoresCfe.id))
    .where(eq(emisores.id, id))
    .limit(1);
  return fila ?? null;
}

/**
 * El nombre con que nace un comercio conocido sólo por el RUC de un QR. Queda
 * hasta que un proveedor de CFE trae el verdadero (`completarEmisor`) o el
 * usuario lo renombra.
 */
export function nombreProvisorio(ruc: string) {
  return `RUC ${ruc}`;
}

const NOMBRE_PROVISORIO = /^RUC \d+$/;

/**
 * Lo que un comprobante le enseña al emisor: el proveedor de CFE detectado
 * probando, si no tenía, y el nombre que trae el proveedor, si todavía tiene el
 * provisorio. El nombre no se toma si otro comercio ya se llama así (eso se
 * resuelve fusionándolos desde /catalogos, no duplicando el nombre), ni si es
 * "Comercio desconocido", el valor por defecto de los parsers.
 * @returns el emisor actualizado, o el mismo si no había nada que cambiar.
 */
export async function completarEmisor(
  emisor: Emisor,
  datos: { nombre: string; proveedorCfeId: number | null }
): Promise<Emisor> {
  const cambios: Partial<Pick<Emisor, "nombre" | "proveedorCfeId">> = {};
  if (datos.proveedorCfeId !== null && emisor.proveedorCfeId === null) {
    cambios.proveedorCfeId = datos.proveedorCfeId;
  }

  const nombre = datos.nombre.trim();
  if (
    NOMBRE_PROVISORIO.test(emisor.nombre) &&
    nombre &&
    nombre !== "Comercio desconocido" &&
    !(await comercioConNombre(nombre, emisor.id))
  ) {
    cambios.nombre = nombre;
  }

  if (Object.keys(cambios).length === 0) return emisor;
  const [actualizado] = await db
    .update(emisores)
    .set(cambios)
    .where(eq(emisores.id, emisor.id))
    .returning();
  return actualizado ?? emisor;
}

export async function crearEmisorPorRuc(datos: { ruc: string; nombre: string }) {
  const rucLimpio = normalizarRuc(datos.ruc);
  await verificarRucLibre(rucLimpio);

  const [emisor] = await db
    .insert(emisores)
    .values({ nombre: datos.nombre, ruc: rucLimpio })
    .returning();

  return emisor;
}

export async function obtenerOCrearEmisorGenerico() {
  const [existente] = await db
    .select()
    .from(emisores)
    .where(eq(emisores.esGenerico, true))
    .limit(1);
  if (existente) return existente;

  const [creado] = await db
    .insert(emisores)
    .values({ nombre: "Varios", esGenerico: true })
    .returning();
  return creado;
}
