"use server";

import { accion } from "@/lib/acciones-server";
import { db } from "@/db";
import { gastos, gastoItems, emisores, itemsCatalogo } from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { aISO, redondearCentavos } from "@/lib/formato";
import {
  fechaLimiteVentanaPrecio,
  normalizarUnidad,
  superaReferencia,
  claveReferencia,
  referenciasDePrecio,
  type UnidadMedida,
} from "@/lib/precios-referencia";
import { leerAjuste } from "@/lib/config-server";
import { revalidarGastos } from "@/lib/revalidacion";
import {
  columnasReferencia,
  obtenerIdItemPagoTarjeta,
  obtenerPreciosReferencia,
} from "@/lib/gastos-server";

export type ReferenciaPrecio = {
  itemCatalogoId: number;
  unidad: UnidadMedida;
  precio: number;
};

export type ReferenciasConMargen = {
  referencias: ReferenciaPrecio[];
  margen: number;
  margenOferta: number;
};

/**
 * Referencias de precio vigentes por ítem+unidad para precargar el formulario
 * de gasto, con el mismo criterio que usa el servidor al guardar.
 * @param itemCatalogoIds Ids de ítems de catálogo a resolver.
 * @param fechaGasto Fecha del gasto, para acotar la ventana de referencia.
 * @param excluirGastoId Gasto a excluir del cálculo (al editar uno existente).
 * @returns Las referencias encontradas y el margen de sobreprecio vigente.
 */
export async function obtenerReferenciasDePrecio(
  itemCatalogoIds: number[],
  fechaGasto: string,
  excluirGastoId?: number
): Promise<ReferenciasConMargen> {
  const idPagoTarjeta = await obtenerIdItemPagoTarjeta();
  const ids = [...new Set(itemCatalogoIds)].filter(
    (id) => Number.isInteger(id) && id > 0 && id !== idPagoTarjeta
  );

  const preciosReferencia = await obtenerPreciosReferencia(
    ids,
    fechaGasto,
    excluirGastoId
  );

  return {
    referencias: [...preciosReferencia].map(([clave, precio]) => {
      const [id, unidad] = clave.split("|");
      return {
        itemCatalogoId: Number(id),
        unidad: normalizarUnidad(unidad),
        precio,
      };
    }),
    margen: await leerAjuste("margenSobreprecioPeso"),
    margenOferta: await leerAjuste("margenOferta"),
  };
}

export type CompraHistorial = {
  gastoItemId: number;
  gastoId: number;
  fecha: string;
  emisorNombre: string;
  cantidad: number;
  unidad: UnidadMedida;
  precio: number;
  total: number;
  esOferta: boolean;
  esPrecioBase: boolean;
  esPesoDesconocido: boolean;
  esSobreprecio: boolean;
  esReferencia: boolean;
  fueraDeVentana: boolean;
};

export type HistorialPrecios = {
  itemNombre: string;
  compras: CompraHistorial[];
  fechaLimite: string;
};

/**
 * Historial de compras de un ítem del catálogo, para responder "¿cuánto pagué
 * antes y dónde?" sin salir del gasto que se está cargando. Marca cuál de las
 * filas es hoy el precio de referencia con `referenciasDePrecio`, el mismo
 * criterio que usa la detección de sobreprecio, que es lo que hace legible
 * una marca. La referencia se elige entre todas las compras de la ventana,
 * no sólo entre las que se devuelven, y la fila de referencia se devuelve
 * siempre, aunque quede más atrás del límite: si no, el formulario dice
 * "ref. $X" y el historial no muestra de dónde sale.
 * @param itemCatalogoId Ítem a consultar.
 * @param limite Cuántas compras recientes devolver, además de la referencia.
 */
export async function obtenerHistorialPrecios(
  itemCatalogoId: number,
  limite = 20
): Promise<HistorialPrecios> {
  const [item] = await db
    .select({ nombre: itemsCatalogo.nombre })
    .from(itemsCatalogo)
    .where(eq(itemsCatalogo.id, itemCatalogoId))
    .limit(1);

  const filas = await db
    .select({
      ...columnasReferencia,
      gastoId: gastoItems.gastoId,
      emisorNombre: emisores.nombre,
      cantidad: gastoItems.cantidad,
      esSobreprecio: gastoItems.esSobreprecio,
    })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .innerJoin(emisores, eq(emisores.id, gastos.emisorId))
    .where(eq(gastoItems.itemCatalogoId, itemCatalogoId))
    .orderBy(desc(gastos.fecha), desc(gastoItems.id));

  const fechaLimite = fechaLimiteVentanaPrecio(
    aISO(new Date()),
    await leerAjuste("ventanaMesesReferencia")
  );
  const referencias = new Set(referenciasDePrecio(filas, fechaLimite).values());

  const compras = filas.filter((f, i) => i < limite || referencias.has(f)).map((f) => ({
    gastoItemId: f.gastoItemId,
    gastoId: f.gastoId,
    fecha: f.fecha,
    emisorNombre: f.emisorNombre,
    cantidad: f.cantidad,
    unidad: normalizarUnidad(f.unidad),
    precio: f.precio,
    total: redondearCentavos(f.precio * f.cantidad),
    esOferta: f.esOferta,
    esPrecioBase: f.esPrecioBase,
    esPesoDesconocido: f.esPesoDesconocido,
    esSobreprecio: f.esSobreprecio,
    esReferencia: referencias.has(f),
    fueraDeVentana: f.fecha < fechaLimite,
  }));

  return {
    itemNombre: item?.nombre ?? "Ítem",
    compras,
    fechaLimite,
  };
}

/**
 * Marca (o desmarca) una compra ya guardada como hecha en oferta. Existe
 * porque el flag no se puede poner al cargar un gasto viejo: la línea puede
 * ser la única del ítem, y entonces el formulario no tiene contra qué
 * sugerirlo.
 *
 * Marcarla limpia el sobreprecio que ese precio hubiera provocado en las demás
 * compras del ítem, y cada línea limpiada guarda en `sobreprecioLimpiadoPor`
 * qué oferta la limpió. Desmarcarla es la operación inversa: vuelve a marcar
 * sólo esas líneas, y sólo si siguen superando la referencia. Nunca se marca
 * un sobreprecio que no haya limpiado esta misma oferta, para no pisar una
 * decisión manual del usuario. La marca de "subió de precio" no se toca:
 * mientras la línea sea oferta queda inerte, y al desmarcarla vuelve.
 * @returns Cuántas líneas dejaron de estar, o volvieron a estar, marcadas
 * como sobreprecio.
 */
export const marcarCompraComoOferta = accion(async (
  gastoItemId: number,
  esOferta: boolean
): Promise<{ sobrepreciosLimpiados: number; sobrepreciosRestaurados: number }> => {
  const [linea] = await db
    .select({
      itemCatalogoId: gastoItems.itemCatalogoId,
      esSobreprecio: gastoItems.esSobreprecio,
      sobreprecioLimpiadoPor: gastoItems.sobreprecioLimpiadoPor,
    })
    .from(gastoItems)
    .where(eq(gastoItems.id, gastoItemId))
    .limit(1);
  if (!linea?.itemCatalogoId) {
    throw new Error("Esa línea no está vinculada a un ítem del catálogo");
  }

  let sobrepreciosLimpiados = 0;
  let sobrepreciosRestaurados = 0;
  if (esOferta) {
    await db
      .update(gastoItems)
      .set({
        esOferta: true,
        esSobreprecio: false,
        sobreprecioLimpiadoPor: linea.esSobreprecio
          ? gastoItemId
          : linea.sobreprecioLimpiadoPor,
      })
      .where(eq(gastoItems.id, gastoItemId));
    sobrepreciosLimpiados = await limpiarSobreprecioDeItem(
      linea.itemCatalogoId,
      gastoItemId
    );
  } else {
    await db
      .update(gastoItems)
      .set({ esOferta: false })
      .where(eq(gastoItems.id, gastoItemId));
    sobrepreciosRestaurados = await restaurarSobreprecioLimpiado(
      linea.itemCatalogoId,
      gastoItemId
    );
  }

  revalidarGastos();
  revalidatePath("/catalogos");
  return { sobrepreciosLimpiados, sobrepreciosRestaurados };
});

const columnasRecalculo = {
  id: gastoItems.id,
  gastoId: gastoItems.gastoId,
  fecha: gastos.fecha,
  unidad: gastoItems.unidad,
  precio: gastoItems.precio,
  esOferta: gastoItems.esOferta,
  esPrecioBase: gastoItems.esPrecioBase,
  esPesoDesconocido: gastoItems.esPesoDesconocido,
};

async function superaReferenciaVigente(
  itemCatalogoId: number,
  fila: { gastoId: number; fecha: string; unidad: string; precio: number },
  margen: number
) {
  const unidad = normalizarUnidad(fila.unidad);
  const referencia = (
    await obtenerPreciosReferencia([itemCatalogoId], fila.fecha, fila.gastoId)
  ).get(claveReferencia(itemCatalogoId, unidad));
  return (
    referencia !== undefined &&
    superaReferencia(fila.precio, referencia, unidad, margen)
  );
}

async function limpiarSobreprecioDeItem(itemCatalogoId: number, ofertaId: number) {
  const margen = await leerAjuste("margenSobreprecioPeso");
  const filas = await db
    .select(columnasRecalculo)
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .where(
      and(
        eq(gastoItems.itemCatalogoId, itemCatalogoId),
        eq(gastoItems.esSobreprecio, true)
      )
    );

  let limpiados = 0;
  for (const fila of filas) {
    if (fila.esOferta || fila.esPesoDesconocido) {
      await db
        .update(gastoItems)
        .set({ esSobreprecio: false })
        .where(eq(gastoItems.id, fila.id));
      limpiados += 1;
      continue;
    }
    if (!(await superaReferenciaVigente(itemCatalogoId, fila, margen))) {
      await db
        .update(gastoItems)
        .set({ esSobreprecio: false, sobreprecioLimpiadoPor: ofertaId })
        .where(eq(gastoItems.id, fila.id));
      limpiados += 1;
    }
  }
  return limpiados;
}

async function restaurarSobreprecioLimpiado(
  itemCatalogoId: number,
  ofertaId: number
) {
  const margen = await leerAjuste("margenSobreprecioPeso");
  const filas = await db
    .select(columnasRecalculo)
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .where(eq(gastoItems.sobreprecioLimpiadoPor, ofertaId));

  let restaurados = 0;
  for (const fila of filas) {
    const vuelveASerSobreprecio =
      !fila.esOferta &&
      !fila.esPesoDesconocido &&
      !fila.esPrecioBase &&
      (await superaReferenciaVigente(itemCatalogoId, fila, margen));
    await db
      .update(gastoItems)
      .set({
        sobreprecioLimpiadoPor: null,
        ...(vuelveASerSobreprecio ? { esSobreprecio: true } : {}),
      })
      .where(eq(gastoItems.id, fila.id));
    if (vuelveASerSobreprecio) restaurados += 1;
  }
  return restaurados;
}
