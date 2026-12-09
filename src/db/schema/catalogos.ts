import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { FORMATOS_PROVEEDOR_CFE } from "../../lib/procesadores";

export const categorias = sqliteTable("categorias", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nombre: text("nombre").notNull().unique(),
  color: text("color"),
  descripcion: text("descripcion"),
  esServicio: integer("es_servicio", { mode: "boolean" })
    .notNull()
    .default(false),
});

export const proveedoresCfe = sqliteTable("proveedores_cfe", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nombre: text("nombre").notNull().unique(),
  urlConsulta: text("url_consulta").notNull(),
  formato: text("formato", { enum: FORMATOS_PROVEEDOR_CFE })
    .notNull()
    .default("otro"),
  probarSinMapeo: integer("probar_sin_mapeo", { mode: "boolean" })
    .notNull()
    .default(false),
});

export const emisores = sqliteTable("emisores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nombre: text("nombre").notNull(),
  ruc: text("ruc").unique(),
  proveedorCfeId: integer("proveedor_cfe_id").references(
    () => proveedoresCfe.id,
    { onDelete: "restrict" }
  ),
  esGenerico: integer("es_generico", { mode: "boolean" })
    .notNull()
    .default(false),
});

export const itemsCatalogo = sqliteTable("items_catalogo", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nombre: text("nombre").notNull(),
  marca: text("marca"),
  tamano: text("tamano"),
  categoriaId: integer("categoria_id")
    .notNull()
    .references(() => categorias.id),
  descripcion: text("descripcion"),
  /**
   * Cómo se vende el ítem: por unidad, por kilo o por litro. Es una propiedad
   * del producto, no de cada compra, así que se elige al crearlo o editarlo y
   * las líneas de gasto la toman de acá. Mismos valores que `UnidadMedida`
   * (`lib/precios-referencia.ts`), escritos a mano porque drizzle-kit no
   * resuelve el alias `@/`.
   */
  unidad: text("unidad", { enum: ["un", "kg", "L"] }).notNull().default("un"),
});

export const itemsAliasTicket = sqliteTable(
  "items_alias_ticket",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemCatalogoId: integer("item_catalogo_id")
      .notNull()
      .references(() => itemsCatalogo.id, { onDelete: "cascade" }),
    texto: text("texto").notNull(),
  },
  (table) => [
    uniqueIndex("items_alias_ticket_unico").on(table.itemCatalogoId, table.texto),
  ]
);

export const itemsSimilaresDescartados = sqliteTable(
  "items_similares_descartados",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemMenorId: integer("item_menor_id")
      .notNull()
      .references(() => itemsCatalogo.id, { onDelete: "cascade" }),
    itemMayorId: integer("item_mayor_id")
      .notNull()
      .references(() => itemsCatalogo.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("items_similares_descartados_unico").on(
      table.itemMenorId,
      table.itemMayorId
    ),
  ]
);
