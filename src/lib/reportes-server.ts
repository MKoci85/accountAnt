import "server-only";

import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  categorias,
  emisores,
  gastoItems,
  gastos,
  itemsCatalogo,
} from "@/db/schema";
import type { FiltrosReporte } from "@/db/tipos";
import {
  claveReferencia,
  etiquetaUnidad,
  fechaLimiteVentanaPrecio,
  normalizarUnidad,
  referenciasDePrecio,
  type UnidadMedida,
} from "@/lib/precios-referencia";
import { leerAjuste } from "@/lib/config-server";
import { noEsCompraEnCuotas } from "@/lib/compras-cuotas-server";
import { aISO } from "@/lib/formato";

export type LineaPlana = {
  gastoId: number;
  fecha: string;
  emisorId: number;
  emisorNombre: string;
  categoriaId: number;
  categoriaNombre: string;
  categoriaColor: string | null;
  itemCatalogoId: number | null;
  itemNombre: string | null;
  itemMarca: string | null;
  itemTamano: string | null;
  cantidad: number;
  unidad: UnidadMedida;
  precio: number;
  total: number;
  esHormiga: boolean;
  esSobreprecio: boolean;
  esOferta: boolean;
  esPesoDesconocido: boolean;
  descripcion: string | null;
};

export type Referencia = {
  minimo: number;
  emisorNombre: string;
  unidad: UnidadMedida;
};

/**
 * Líneas de gasto del período, sin las compras pagadas en cuotas (cuentan sus cuotas).
 * @param filtros rango de fechas y filtros opcionales de categoría/emisor
 * @returns las líneas ordenadas por fecha, con la unidad normalizada y su total
 */
export async function obtenerLineas(
  filtros: FiltrosReporte
): Promise<LineaPlana[]> {
  const condiciones = [
    gte(gastos.fecha, filtros.desde),
    lte(gastos.fecha, filtros.hasta),
    noEsCompraEnCuotas,
  ];
  if (filtros.categoriaIds?.length) {
    condiciones.push(inArray(gastoItems.categoriaId, filtros.categoriaIds));
  }
  if (filtros.emisorIds?.length) {
    condiciones.push(inArray(gastos.emisorId, filtros.emisorIds));
  }

  const filas = await db
    .select({
      gastoId: gastos.id,
      fecha: gastos.fecha,
      emisorId: emisores.id,
      emisorNombre: emisores.nombre,
      categoriaId: categorias.id,
      categoriaNombre: categorias.nombre,
      categoriaColor: categorias.color,
      itemCatalogoId: itemsCatalogo.id,
      itemNombre: itemsCatalogo.nombre,
      itemMarca: itemsCatalogo.marca,
      itemTamano: itemsCatalogo.tamano,
      cantidad: gastoItems.cantidad,
      unidad: gastoItems.unidad,
      precio: gastoItems.precio,
      esHormiga: gastoItems.esHormiga,
      esSobreprecio: gastoItems.esSobreprecio,
      esOferta: gastoItems.esOferta,
      esPesoDesconocido: gastoItems.esPesoDesconocido,
      descripcion: gastoItems.descripcion,
    })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .innerJoin(emisores, eq(emisores.id, gastos.emisorId))
    .innerJoin(categorias, eq(categorias.id, gastoItems.categoriaId))
    .leftJoin(itemsCatalogo, eq(itemsCatalogo.id, gastoItems.itemCatalogoId))
    .where(and(...condiciones))
    .orderBy(asc(gastos.fecha));

  return filas.map((f) => ({
    ...f,
    unidad: normalizarUnidad(f.unidad),
    total: f.precio * f.cantidad,
  }));
}

/**
 * Precio de referencia vigente de cada producto y unidad, sobre toda la base (no sólo el período).
 * @returns mapa por `claveReferencia` con el mínimo, su comercio y su unidad
 */
export async function obtenerReferenciasPrecio(): Promise<
  Map<string, Referencia>
> {
  const fechaLimite = fechaLimiteVentanaPrecio(
    aISO(new Date()),
    await leerAjuste("ventanaMesesReferencia")
  );

  const filas = await db
    .select({
      gastoItemId: gastoItems.id,
      itemCatalogoId: gastoItems.itemCatalogoId,
      unidad: gastoItems.unidad,
      precio: gastoItems.precio,
      fecha: gastos.fecha,
      esPrecioBase: gastoItems.esPrecioBase,
      esOferta: gastoItems.esOferta,
      esPesoDesconocido: gastoItems.esPesoDesconocido,
      emisorNombre: emisores.nombre,
    })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .innerJoin(emisores, eq(emisores.id, gastos.emisorId))
    .where(gte(gastos.fecha, fechaLimite));

  return new Map(
    [...referenciasDePrecio(filas, fechaLimite)].map(
      ([clave, compra]): [string, Referencia] => [
        clave,
        {
          minimo: compra.precio,
          emisorNombre: compra.emisorNombre,
          unidad: normalizarUnidad(compra.unidad),
        },
      ]
    )
  );
}

/**
 * Precio contra el que se mide lo pagado de más: el mínimo, más el margen de peso si se vende por kg o L.
 * @param referencia referencia del producto
 * @param margen ajuste `margenSobreprecioPeso`
 * @returns precio comparable en la unidad de la referencia
 */
export function precioReferenciaComparable(
  referencia: Referencia,
  margen: number
): number {
  return referencia.unidad === "un"
    ? referencia.minimo
    : referencia.minimo * (1 + margen);
}

/**
 * Referencia de una línea, si es de un ítem del catálogo y hay una para su unidad.
 * @param referencias resultado de `obtenerReferenciasPrecio`
 * @param itemCatalogoId ítem de la línea
 * @param unidad unidad normalizada de la línea
 */
export function referenciaDe(
  referencias: Map<string, Referencia>,
  itemCatalogoId: number | null,
  unidad: UnidadMedida
): Referencia | undefined {
  return itemCatalogoId == null
    ? undefined
    : referencias.get(claveReferencia(itemCatalogoId, unidad));
}

export type LineaConSobreprecio = LineaPlana & {
  referencia: Referencia | undefined;
  pagadoDeMas: number;
};

/**
 * Las líneas del período con lo pagado de más en cada una: sólo las marcadas
 * con sobreprecio, contra el precio de referencia comparable de su ítem y unidad.
 * @param filtros rango de fechas y filtros opcionales de categoría/emisor
 */
export async function obtenerLineasConSobreprecio(
  filtros: FiltrosReporte
): Promise<LineaConSobreprecio[]> {
  const referencias = await obtenerReferenciasPrecio();
  const margen = await leerAjuste("margenSobreprecioPeso");
  return (await obtenerLineas(filtros)).map((linea) => {
    const referencia = linea.esSobreprecio
      ? referenciaDe(referencias, linea.itemCatalogoId, linea.unidad)
      : undefined;
    return {
      ...linea,
      referencia,
      pagadoDeMas: referencia
        ? (linea.precio - precioReferenciaComparable(referencia, margen)) *
          linea.cantidad
        : 0,
    };
  });
}

/**
 * Los totales del resumen de `/reportes`. El potencial de ahorro es lo hormiga
 * más el sobreprecio, sin contar dos veces el sobreprecio de lo hormiga.
 * @param lineas resultado de `obtenerLineasConSobreprecio`, ya filtrado
 */
export function totalesDeLineas(lineas: LineaConSobreprecio[]) {
  const totalGastado = lineas.reduce((acc, l) => acc + l.total, 0);
  const hormiga = lineas.filter((l) => l.esHormiga);
  const totalHormiga = hormiga.reduce((acc, l) => acc + l.total, 0);
  const totalSobreprecio = lineas.reduce((acc, l) => acc + l.pagadoDeMas, 0);
  const sobreprecioEnHormiga = hormiga.reduce((acc, l) => acc + l.pagadoDeMas, 0);
  return {
    totalGastado,
    totalHormiga,
    totalSobreprecio,
    potencialAhorro: totalHormiga + totalSobreprecio - sobreprecioEnHormiga,
    cantidadGastos: new Set(lineas.map((l) => l.gastoId)).size,
  };
}

/**
 * El bloque "Qué estás pagando de más": por ítem, lo pagado de más, en cuántas
 * compras, el precio máximo pagado y la referencia, del que más al que menos.
 * @param lineas resultado de `obtenerLineasConSobreprecio`, ya filtrado
 */
export function itemsConSobreprecio(lineas: LineaConSobreprecio[]) {
  const porItem = new Map<
    number,
    {
      itemCatalogoId: number;
      nombre: string;
      marca: string | null;
      comprasConSobreprecio: number;
      totalPagado: number;
      pagadoDeMas: number;
      precioMinimoConocido: number;
      unidadReferencia: string;
      dondeEstaMasBarato: string;
      precioPagadoMax: number;
    }
  >();
  for (const linea of lineas) {
    const { referencia } = linea;
    if (!referencia || linea.itemCatalogoId == null) continue;

    let item = porItem.get(linea.itemCatalogoId);
    if (!item) {
      item = {
        itemCatalogoId: linea.itemCatalogoId,
        nombre: linea.itemNombre ?? "Sin detalle",
        marca: linea.itemMarca,
        comprasConSobreprecio: 0,
        totalPagado: 0,
        pagadoDeMas: 0,
        precioMinimoConocido: referencia.minimo,
        unidadReferencia: etiquetaUnidad(referencia.unidad),
        dondeEstaMasBarato: referencia.emisorNombre,
        precioPagadoMax: 0,
      };
      porItem.set(linea.itemCatalogoId, item);
    }
    item.comprasConSobreprecio += 1;
    item.totalPagado += linea.total;
    item.pagadoDeMas += linea.pagadoDeMas;
    item.precioPagadoMax = Math.max(item.precioPagadoMax, linea.precio);
  }

  return Array.from(porItem.values()).sort((a, b) => b.pagadoDeMas - a.pagadoDeMas);
}
