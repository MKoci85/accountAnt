import "server-only";

import { esRepetido } from "@/lib/acciones-server";
import { db } from "@/db";
import {
  gastos,
  gastoItems,
  categorias,
  emisores,
  itemsCatalogo,
  comprasEnCuotas,
  cuotasCompra,
} from "@/db/schema";
import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { ITEM_PAGO_TARJETA } from "@/lib/clasificacion-comercios";
import {
  fechaLimiteVentanaPrecio,
  normalizarUnidad,
  superaReferencia,
  claveReferencia,
  referenciasDePrecio,
  type UnidadMedida,
} from "@/lib/precios-referencia";
import { leerAjuste } from "@/lib/config-server";
import {
  crearPlan,
  vincularCuotasImportadas,
  type DatosPlan,
} from "@/lib/compras-cuotas-server";

export type NuevoGastoItem = {
  itemCatalogoId?: number | null;
  descripcion?: string | null;
  categoriaId: number;
  cantidad: number;
  unidad?: UnidadMedida;
  precio: number;
  esHormiga?: boolean;
  esSobreprecio?: boolean;
  sobreprecioResuelto?: boolean;
  esPrecioBase?: boolean;
  esPesoDesconocido?: boolean;
  esOferta?: boolean;
};

export const columnasReferencia = {
  gastoItemId: gastoItems.id,
  itemCatalogoId: gastoItems.itemCatalogoId,
  unidad: gastoItems.unidad,
  precio: gastoItems.precio,
  fecha: gastos.fecha,
  esPrecioBase: gastoItems.esPrecioBase,
  esOferta: gastoItems.esOferta,
  esPesoDesconocido: gastoItems.esPesoDesconocido,
};

export async function obtenerPreciosReferencia(
  itemCatalogoIds: number[],
  fechaGasto: string,
  excluirGastoId?: number
) {
  if (!itemCatalogoIds.length) return new Map<string, number>();

  const fechaLimite = fechaLimiteVentanaPrecio(
    fechaGasto,
    await leerAjuste("ventanaMesesReferencia")
  );
  const condiciones = [
    inArray(gastoItems.itemCatalogoId, itemCatalogoIds),
    gte(gastos.fecha, fechaLimite),
  ];
  if (excluirGastoId) {
    condiciones.push(sql`${gastoItems.gastoId} != ${excluirGastoId}`);
  }

  const filas = await db
    .select(columnasReferencia)
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .where(and(...condiciones));

  return new Map(
    [...referenciasDePrecio(filas, fechaLimite)].map(([clave, compra]) => [
      clave,
      compra.precio,
    ])
  );
}

export async function obtenerIdItemPagoTarjeta() {
  const [item] = await db
    .select({ id: itemsCatalogo.id })
    .from(itemsCatalogo)
    .where(sql`lower(${itemsCatalogo.nombre}) = lower(${ITEM_PAGO_TARJETA})`)
    .limit(1);
  return item?.id;
}

export async function conSobreprecioDetectado(
  items: NuevoGastoItem[],
  fechaGasto: string,
  excluirGastoId?: number
) {
  const idPagoTarjeta = await obtenerIdItemPagoTarjeta();

  const idsComparables = items
    .map((i) => i.itemCatalogoId)
    .filter((id): id is number => id != null && id !== idPagoTarjeta);

  const preciosReferencia = await obtenerPreciosReferencia(
    idsComparables,
    fechaGasto,
    excluirGastoId
  );
  const margen = await leerAjuste("margenSobreprecioPeso");

  return items.map((item) => {
    if (item.esPesoDesconocido) return { ...item, esSobreprecio: false };
    if (item.esOferta) return { ...item, esSobreprecio: false };
    if (item.esPrecioBase) return { ...item, esSobreprecio: false };
    if (item.itemCatalogoId != null && item.itemCatalogoId === idPagoTarjeta) {
      return { ...item, esSobreprecio: false };
    }
    if (item.sobreprecioResuelto) {
      return { ...item, esSobreprecio: !!item.esSobreprecio };
    }
    if (item.esSobreprecio) return item;
    if (item.itemCatalogoId == null) {
      return { ...item, esSobreprecio: false };
    }
    const unidad = normalizarUnidad(item.unidad);
    const referencia = preciosReferencia.get(
      claveReferencia(item.itemCatalogoId, unidad)
    );
    return {
      ...item,
      esSobreprecio:
        referencia !== undefined &&
        superaReferencia(item.precio, referencia, unidad, margen),
    };
  });
}

export function filasGastoItems(gastoId: number, items: NuevoGastoItem[]) {
  return items.map((item) => ({
    gastoId,
    itemCatalogoId: item.itemCatalogoId ?? null,
    descripcion: item.descripcion ?? null,
    categoriaId: item.categoriaId,
    cantidad: item.cantidad,
    unidad: normalizarUnidad(item.unidad),
    precio: item.precio,
    esHormiga: item.esHormiga ?? false,
    esSobreprecio: item.esSobreprecio ?? false,
    esPrecioBase: item.esPrecioBase ?? false,
    esOferta: item.esOferta ?? false,
    esPesoDesconocido: item.esPesoDesconocido ?? false,
  }));
}

export type NuevoGastoDatos = {
  emisorId: number;
  fecha: string;
  items: NuevoGastoItem[];
  tipoCfe?: string;
  serie?: string;
  numero?: string;
  montoTotal?: number | null;
  gastoFijoId?: number | null;
  /** Comprobante de la bandeja de entrada que este gasto resuelve. */
  entranteId?: number;
  /** Guardado automático: queda marcado hasta que el usuario lo revise. */
  sinRevisar?: boolean;
  /** Se pagó en cuotas: el gasto queda como compra y suman sus cuotas. */
  cuotas?: DatosPlan;
};

/**
 * Inserta el gasto y sus líneas, con la detección de sobreprecio ya resuelta.
 * No revalida ni redirige: es el paso común entre el formulario (que navega a
 * `/gastos`) y el pago de un gasto fijo (que se queda en su pantalla).
 * @returns El id del gasto creado.
 */
export async function guardarGasto(
  datos: NuevoGastoDatos
): Promise<{ id: number }> {
  if (!datos.items.length) {
    throw new Error("El gasto necesita al menos un ítem");
  }

  const items = await conSobreprecioDetectado(datos.items, datos.fecha);

  try {
    return db.transaction((tx) => {
      const gasto = tx
        .insert(gastos)
        .values({
          fecha: datos.fecha,
          emisorId: datos.emisorId,
          tipoCfe: datos.tipoCfe ?? null,
          serie: datos.serie ?? null,
          numero: datos.numero ?? null,
          montoTotal: datos.montoTotal ?? null,
          creadoEn: new Date().toISOString(),
          gastoFijoId: datos.gastoFijoId ?? null,
          sinRevisar: datos.sinRevisar ?? false,
        })
        .returning()
        .get();

      tx.insert(gastoItems).values(filasGastoItems(gasto.id, items)).run();

      if (datos.cuotas) {
        vincularCuotasImportadas(tx, crearPlan(tx, gasto.id, datos.cuotas));
      }

      return { id: gasto.id };
    });
  } catch (e) {
    if (esRepetido(e)) {
      throw new Error("Este comprobante ya fue cargado antes para este comercio.");
    }
    throw e;
  }
}

export type GastoResumen = {
  id: number;
  fecha: string;
  creadoEn: string | null;
  emisorId: number;
  emisorNombre: string;
  emisorGenerico: boolean;
  sinComprobante: boolean;
  emisorPendiente: boolean;
  /** Guardado automático que todavía no se revisó. */
  sinRevisar: boolean;
  categorias: { id: number; nombre: string; color: string | null }[];
  itemsNombres: string[];
  /** Ítems del catálogo del gasto, para bajar desde /reportes a un ítem exacto. */
  itemsIds: number[];
  cantidadItems: number;
  montoTotal: number;
  /** Es una compra en cuotas: no suma, suman sus cuotas. */
  enCuotas: { cantidad: number; pagadas: number } | null;
  /** Es la cuota de una compra en cuotas. */
  cuotaDe: { numero: number; cantidad: number; compraGastoId: number } | null;
};

export async function listarGastosConDetalle() {
  const filas = await db
    .select({
      gastoId: gastos.id,
      fecha: gastos.fecha,
      creadoEn: gastos.creadoEn,
      serie: gastos.serie,
      sinRevisar: gastos.sinRevisar,
      emisorId: emisores.id,
      emisorNombre: emisores.nombre,
      emisorRuc: emisores.ruc,
      emisorGenerico: emisores.esGenerico,
      proveedorCfeId: emisores.proveedorCfeId,
      categoriaId: categorias.id,
      categoriaNombre: categorias.nombre,
      categoriaColor: categorias.color,
      itemId: itemsCatalogo.id,
      itemNombre: itemsCatalogo.nombre,
      descripcionLinea: gastoItems.descripcion,
      cantidad: gastoItems.cantidad,
      unidad: gastoItems.unidad,
      precio: gastoItems.precio,
    })
    .from(gastos)
    .innerJoin(emisores, eq(gastos.emisorId, emisores.id))
    .leftJoin(gastoItems, eq(gastoItems.gastoId, gastos.id))
    .leftJoin(categorias, eq(categorias.id, gastoItems.categoriaId))
    .leftJoin(itemsCatalogo, eq(itemsCatalogo.id, gastoItems.itemCatalogoId))
    .orderBy(desc(gastos.fecha), desc(gastos.id));

  const compras = new Map(
    db
      .select({
        gastoId: comprasEnCuotas.gastoId,
        cantidad: comprasEnCuotas.cantidadCuotas,
        pagadas: sql<number>`coalesce(sum(${cuotasCompra.pagada}), 0)`,
      })
      .from(comprasEnCuotas)
      .leftJoin(cuotasCompra, eq(cuotasCompra.compraId, comprasEnCuotas.id))
      .groupBy(comprasEnCuotas.id)
      .all()
      .map((c) => [c.gastoId, { cantidad: c.cantidad, pagadas: c.pagadas }])
  );
  const cuotas = new Map(
    db
      .select({
        gastoId: cuotasCompra.gastoId,
        numero: cuotasCompra.numero,
        cantidad: comprasEnCuotas.cantidadCuotas,
        compraGastoId: comprasEnCuotas.gastoId,
      })
      .from(cuotasCompra)
      .innerJoin(comprasEnCuotas, eq(comprasEnCuotas.id, cuotasCompra.compraId))
      .where(isNotNull(cuotasCompra.gastoId))
      .all()
      .map(({ gastoId, ...c }) => [gastoId, c])
  );

  const porGasto = new Map<number, GastoResumen>();

  for (const fila of filas) {
    let gasto = porGasto.get(fila.gastoId);
    if (!gasto) {
      gasto = {
        id: fila.gastoId,
        fecha: fila.fecha,
        creadoEn: fila.creadoEn,
        emisorId: fila.emisorId,
        emisorNombre: fila.emisorNombre,
        emisorGenerico: fila.emisorGenerico,
        sinComprobante: fila.serie === null,
        emisorPendiente:
          fila.emisorRuc !== null && fila.proveedorCfeId === null,
        sinRevisar: fila.sinRevisar,
        categorias: [],
        itemsNombres: [],
        itemsIds: [],
        cantidadItems: 0,
        montoTotal: 0,
        enCuotas: compras.get(fila.gastoId) ?? null,
        cuotaDe: cuotas.get(fila.gastoId) ?? null,
      };
      porGasto.set(fila.gastoId, gasto);
    }
    if (fila.categoriaId && !gasto.categorias.some((c) => c.id === fila.categoriaId)) {
      gasto.categorias.push({
        id: fila.categoriaId,
        nombre: fila.categoriaNombre!,
        color: fila.categoriaColor,
      });
    }
    const nombre = fila.itemNombre ?? fila.descripcionLinea;
    if (nombre) {
      gasto.itemsNombres.push(nombre);
    }
    if (fila.itemId !== null && !gasto.itemsIds.includes(fila.itemId)) {
      gasto.itemsIds.push(fila.itemId);
    }
    if (fila.cantidad !== null && fila.precio !== null) {
      gasto.cantidadItems += 1;
      gasto.montoTotal += fila.cantidad * fila.precio;
    }
  }

  return Array.from(porGasto.values());
}

/**
 * De los ítems dados, cuáles heredan la marca de gasto hormiga en ese comercio.
 * La calificación es de ítem + comercio, nunca del ítem solo: el mismo café es
 * hormiga en el bar de la esquina y no lo es en una estación de ruta. Alcanza
 * con una compra marcada ahí: se lee el dato actual, así que la forma de
 * apagar la herencia es desmarcar esas compras.
 * @returns Ids de ítems de catálogo con alguna compra hormiga en ese comercio.
 */
export async function obtenerHormigaHeredada(
  emisorId: number,
  itemCatalogoIds: number[]
): Promise<number[]> {
  const ids = Array.from(new Set(itemCatalogoIds));
  if (!ids.length) return [];

  const filas = await db
    .selectDistinct({ itemCatalogoId: gastoItems.itemCatalogoId })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastoItems.gastoId, gastos.id))
    .where(
      and(
        eq(gastos.emisorId, emisorId),
        inArray(gastoItems.itemCatalogoId, ids),
        eq(gastoItems.esHormiga, true)
      )
    );

  return filas.flatMap((f) => (f.itemCatalogoId === null ? [] : [f.itemCatalogoId]));
}
