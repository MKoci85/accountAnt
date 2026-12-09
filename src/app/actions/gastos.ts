"use server";

import { accion } from "@/lib/acciones-server";
import { db } from "@/db";
import {
  gastos,
  gastoItems,
  categorias,
  emisores,
  itemsCatalogo,
  gastosCombinablesDescartados,
  movimientosEstadoCuenta,
} from "@/db/schema";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { redirect, notFound } from "next/navigation";
import { aISO, mesEnCurso } from "@/lib/formato";
import {
  agruparGastosCombinables,
  clavePar,
  paresDe,
  paresHeredados,
} from "@/lib/duplicados";
import {
  cuotasDeGasto,
  gastosDeCuotas,
  noEsCompraEnCuotas,
  totalCuotasPorPagar,
} from "@/lib/compras-cuotas-server";
import {
  MENSAJE_BLOQUEO_POR_MES,
  borrarEntrante,
  resumenDeBandeja,
} from "@/lib/entrantes-server";
import type { GastoDetalle } from "@/db/tipos";
import { revalidarBandeja, revalidarGastos } from "@/lib/revalidacion";
import {
  conSobreprecioDetectado,
  filasGastoItems,
  guardarGasto,
  listarGastosConDetalle,
} from "@/lib/gastos-server";
import * as dominio from "@/lib/gastos-server";
import type { NuevoGastoItem, NuevoGastoDatos } from "@/lib/gastos-server";

/**
 * Alta desde el formulario. El bloqueo por mes es de la carga manual: resolver
 * un entrante es justo lo que lo destraba, y pagar un gasto fijo va por
 * `guardarGasto` y no pasa por acá.
 */
export const crearGasto = accion(async (datos: NuevoGastoDatos) => {
  if (!datos.entranteId && (await resumenDeBandeja()).bloqueada) {
    throw new Error(MENSAJE_BLOQUEO_POR_MES);
  }
  await guardarGasto(datos);
  if (datos.entranteId) {
    await borrarEntrante(datos.entranteId);
    revalidarBandeja();
  }

  revalidarGastos();
  redirect("/gastos");
});

/** Guardar desde el formulario es haberlo revisado: limpia `sinRevisar`. */
export const editarGasto = accion(async (
  id: number,
  datos: {
    emisorId: number;
    fecha: string;
    items: NuevoGastoItem[];
    redirigirA?: string;
  }
) => {
  if (!datos.items.length) {
    throw new Error("El gasto necesita al menos un ítem");
  }

  const items = await conSobreprecioDetectado(datos.items, datos.fecha, id);

  db.transaction((tx) => {
    tx.update(gastos)
      .set({ fecha: datos.fecha, emisorId: datos.emisorId, sinRevisar: false })
      .where(eq(gastos.id, id))
      .run();

    tx.delete(gastoItems).where(eq(gastoItems.gastoId, id)).run();

    tx.insert(gastoItems).values(filasGastoItems(id, items)).run();
  });

  revalidarGastos(id);
  const destino =
    datos.redirigirA?.startsWith("/") && !datos.redirigirA.startsWith("//")
      ? datos.redirigirA
      : `/gastos/${id}`;
  redirect(destino);
});

/**
 * Da por revisados todos los gastos que se guardaron solos. No cambia nada del
 * gasto: sólo apaga el aviso.
 */
export const marcarGastosRevisados = accion(async () => {
  db.update(gastos).set({ sinRevisar: false }).where(eq(gastos.sinRevisar, true)).run();
  revalidarGastos();
});

export const borrarGasto = accion(async (id: number) => {
  db.delete(gastos).where(eq(gastos.id, id)).run();

  revalidarGastos();
});

/**
 * Combina dos o más gastos del mismo comercio y misma fecha en uno solo: sus
 * líneas pasan todas al gasto que queda (el que tiene comprobante, o el de
 * menor id) y los demás se borran. Las líneas de estado de cuenta y el gasto
 * fijo que apuntaban a los absorbidos pasan al que queda: si no, el
 * `ON DELETE set null` los dejaría sin gasto.
 * @param idsGastos Ids de los gastos a combinar.
 */
export const combinarGastos = accion(async (idsGastos: number[]) => {
  const idsUnicos = Array.from(new Set(idsGastos));
  if (idsUnicos.length < 2) {
    throw new Error("Elegí al menos dos gastos para combinar");
  }

  const filas = await db
    .select({
      id: gastos.id,
      fecha: gastos.fecha,
      emisorId: gastos.emisorId,
      serie: gastos.serie,
      montoTotal: gastos.montoTotal,
      gastoFijoId: gastos.gastoFijoId,
    })
    .from(gastos)
    .where(inArray(gastos.id, idsUnicos));

  if (filas.length !== idsUnicos.length) {
    throw new Error("Alguno de los gastos ya no existe");
  }

  const [primero, ...resto] = filas;
  if (resto.some((f) => f.emisorId !== primero.emisorId || f.fecha !== primero.fecha)) {
    throw new Error("Solo se pueden combinar gastos del mismo comercio y fecha");
  }

  const deCuotas = gastosDeCuotas();
  if (filas.some((f) => deCuotas.has(f.id))) {
    throw new Error("Una compra en cuotas o una cuota no se combinan con otros gastos");
  }

  if (filas.filter((f) => f.serie !== null).length > 1) {
    throw new Error("No se pueden combinar dos gastos que ya tienen comprobante propio");
  }

  const destino = filas.find((f) => f.serie !== null) ?? primero;
  const idsAEliminar = idsUnicos.filter((id) => id !== destino.id);

  const montoTotalCombinado = filas.some((f) => f.montoTotal != null)
    ? filas.reduce((acc, f) => acc + (f.montoTotal ?? 0), 0)
    : null;
  const gastoFijoId =
    destino.gastoFijoId ?? filas.find((f) => f.gastoFijoId !== null)?.gastoFijoId ?? null;

  db.transaction((tx) => {
    tx.update(gastoItems)
      .set({ gastoId: destino.id })
      .where(inArray(gastoItems.gastoId, idsAEliminar))
      .run();

    tx.update(movimientosEstadoCuenta)
      .set({ gastoId: destino.id })
      .where(inArray(movimientosEstadoCuenta.gastoId, idsAEliminar))
      .run();

    const descartesHeredados = paresHeredados(
      tx
        .select({
          menor: gastosCombinablesDescartados.gastoMenorId,
          mayor: gastosCombinablesDescartados.gastoMayorId,
        })
        .from(gastosCombinablesDescartados)
        .where(
          or(
            inArray(gastosCombinablesDescartados.gastoMenorId, idsAEliminar),
            inArray(gastosCombinablesDescartados.gastoMayorId, idsAEliminar)
          )
        )
        .all()
        .map((d): [number, number] => [d.menor, d.mayor]),
      idsAEliminar,
      destino.id
    ).map(([gastoMenorId, gastoMayorId]) => ({ gastoMenorId, gastoMayorId }));
    if (descartesHeredados.length > 0) {
      tx.insert(gastosCombinablesDescartados)
        .values(descartesHeredados)
        .onConflictDoNothing()
        .run();
    }

    tx.update(gastos)
      .set({ montoTotal: montoTotalCombinado, gastoFijoId })
      .where(eq(gastos.id, destino.id))
      .run();

    tx.delete(gastos).where(inArray(gastos.id, idsAEliminar)).run();
  });

  revalidarGastos();
});

/**
 * @returns las claves (`clavePar`) de los pares de gastos que el usuario ya
 * marcó como compras distintas.
 */
export async function listarGastosCombinablesDescartados() {
  const filas = await db
    .select({
      menor: gastosCombinablesDescartados.gastoMenorId,
      mayor: gastosCombinablesDescartados.gastoMayorId,
    })
    .from(gastosCombinablesDescartados);
  return filas.map((f) => clavePar(f.menor, f.mayor));
}

/**
 * Registra que los gastos elegidos son compras distintas aunque compartan
 * comercio y fecha (dos idas al súper el mismo día), para que dejen de
 * ofrecerse como combinables entre sí.
 */
export const descartarGastosCombinables = accion(async (ids: number[]) => {
  const pares = paresDe(ids);
  if (pares.length === 0) {
    throw new Error("Elegí al menos dos gastos");
  }
  await db
    .insert(gastosCombinablesDescartados)
    .values(pares.map(([gastoMenorId, gastoMayorId]) => ({ gastoMenorId, gastoMayorId })))
    .onConflictDoNothing();
  revalidarGastos();
});

export async function obtenerGasto(id: number): Promise<GastoDetalle> {
  const [cabecera] = await db
    .select({
      id: gastos.id,
      fecha: gastos.fecha,
      emisorId: gastos.emisorId,
      emisorNombre: emisores.nombre,
      emisorRuc: emisores.ruc,
      tipoCfe: gastos.tipoCfe,
      serie: gastos.serie,
      numero: gastos.numero,
      montoTotal: gastos.montoTotal,
    })
    .from(gastos)
    .innerJoin(emisores, eq(gastos.emisorId, emisores.id))
    .where(eq(gastos.id, id))
    .limit(1);

  if (!cabecera) notFound();

  const items = await db
    .select({
      id: gastoItems.id,
      itemCatalogoId: gastoItems.itemCatalogoId,
      itemNombre: itemsCatalogo.nombre,
      itemMarca: itemsCatalogo.marca,
      itemTamano: itemsCatalogo.tamano,
      itemUnidad: itemsCatalogo.unidad,
      descripcion: gastoItems.descripcion,
      categoriaId: gastoItems.categoriaId,
      categoriaNombre: categorias.nombre,
      cantidad: gastoItems.cantidad,
      unidad: gastoItems.unidad,
      precio: gastoItems.precio,
      esHormiga: gastoItems.esHormiga,
      esSobreprecio: gastoItems.esSobreprecio,
      esPrecioBase: gastoItems.esPrecioBase,
      esPesoDesconocido: gastoItems.esPesoDesconocido,
      esOferta: gastoItems.esOferta,
    })
    .from(gastoItems)
    .leftJoin(itemsCatalogo, eq(itemsCatalogo.id, gastoItems.itemCatalogoId))
    .innerJoin(categorias, eq(categorias.id, gastoItems.categoriaId))
    .where(eq(gastoItems.gastoId, id));

  const cuota = db
    .select({
      numero: movimientosEstadoCuenta.cuotaNumero,
      total: movimientosEstadoCuenta.cuotasTotal,
      fechaCompra: movimientosEstadoCuenta.fecha,
      estadoCuentaId: movimientosEstadoCuenta.estadoCuentaId,
    })
    .from(movimientosEstadoCuenta)
    .where(
      and(
        eq(movimientosEstadoCuenta.gastoId, id),
        isNotNull(movimientosEstadoCuenta.cuotaNumero),
        isNotNull(movimientosEstadoCuenta.cuotasTotal)
      )
    )
    .orderBy(desc(movimientosEstadoCuenta.id))
    .get();

  return {
    ...cabecera,
    cuota:
      cuota && cuota.numero !== null && cuota.total !== null
        ? { ...cuota, numero: cuota.numero, total: cuota.total }
        : null,
    ...cuotasDeGasto(id),
    items,
  };
}

export async function listarGastos() {
  return listarGastosConDetalle();
}

export async function obtenerResumenDashboard() {
  const hoy = new Date();
  const { desde: inicioMes } = mesEnCurso(hoy);
  const mesSiguiente = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1);
  const inicioMesSiguiente = aISO(mesSiguiente);

  const [todos, descartados] = await Promise.all([
    listarGastosConDetalle(),
    listarGastosCombinablesDescartados(),
  ]);
  const gastosDelMes = todos.filter(
    (g) => g.fecha >= inicioMes && g.fecha < inicioMesSiguiente
  );

  const totalMes = gastosDelMes
    .filter((g) => !g.enCuotas)
    .reduce((acc, g) => acc + g.montoTotal, 0);

  const totalHormiga = await db
    .select({
      total: sql<number>`coalesce(sum(${gastoItems.precio} * ${gastoItems.cantidad}), 0)`,
    })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .where(
      and(
        eq(gastoItems.esHormiga, true),
        gte(gastos.fecha, inicioMes),
        lt(gastos.fecha, inicioMesSiguiente),
        noEsCompraEnCuotas
      )
    )
    .then((r) => r[0]?.total ?? 0);

  const emisoresPendientes = await db
    .select({ id: emisores.id })
    .from(emisores)
    .where(and(isNotNull(emisores.ruc), isNull(emisores.proveedorCfeId)));

  return {
    totalMes,
    cantidadGastosMes: gastosDelMes.length,
    totalHormiga,
    porcentajeHormiga: totalMes > 0 ? Math.round((totalHormiga / totalMes) * 100) : 0,
    emisoresPendientes: emisoresPendientes.length,
    gastosSinRevisar: todos.filter((g) => g.sinRevisar).length,
    gruposGastosCombinables: agruparGastosCombinables(
      todos.map((g) => ({ ...g, enCuotas: !!g.enCuotas || !!g.cuotaDe })),
      new Set(descartados)
    ).length,
    cuotasPorPagar: totalCuotasPorPagar(),
    gastosRecientes: gastosDelMes.slice(0, 5),
  };
}

/**
 * De los ítems dados, cuáles heredan la marca de gasto hormiga en ese comercio
 * (ver `obtenerHormigaHeredada` en `lib/gastos-server.ts`).
 * @returns Ids de ítems de catálogo con alguna compra hormiga en ese comercio.
 */
export async function obtenerHormigaHeredada(emisorId: number, itemCatalogoIds: number[]) {
  if (!Number.isInteger(emisorId) || !Array.isArray(itemCatalogoIds)) return [];
  return dominio.obtenerHormigaHeredada(
    emisorId,
    itemCatalogoIds.filter((id) => Number.isInteger(id))
  );
}
