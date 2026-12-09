"use server";

import { desenvolver } from "@/lib/resultado";
import { accion } from "@/lib/acciones-server";
import { db } from "@/db";
import {
  emisores,
  gastos,
  gastosFijos,
  gastosEntrantes,
  emisorAlias,
} from "@/db/schema";
import { asc, eq, inArray } from "drizzle-orm";
import type { FormatoProveedorCfe } from "@/lib/procesadores";
import {
  aliasDeFusion,
  comprobantesRepetidos,
  datosDelFusionado,
  problemaParaFusionar,
} from "@/lib/emisores";
import type { Emisor } from "@/db/tipos";
import { revalidarBandeja, revalidarCatalogos } from "@/lib/revalidacion";
import * as catalogo from "@/lib/catalogo-server";
import {
  normalizarRuc,
  verificarRucLibre,
  verificarNombreLibre,
} from "@/lib/catalogo-server";
import { obtenerOCrearProveedorCfe } from "@/app/actions/proveedores-cfe";

/** Comercios cuyo nombre contiene el texto, sin el genérico; a lo sumo 10. */
export async function buscarEmisores(query: string) {
  return catalogo.buscarEmisores(String(query ?? ""));
}

/**
 * El comercio genérico ("Varios") para compras sueltas: lo crea la primera vez,
 * por eso es una escritura y va con `accion`.
 */
export const obtenerOCrearEmisorGenerico = accion(async () => {
  const emisor = await catalogo.obtenerOCrearEmisorGenerico();
  revalidarCatalogos();
  return emisor;
});

export async function listarEmisores() {
  return db.select().from(emisores).orderBy(asc(emisores.nombre));
}

export const crearEmisor = accion(async (datos: {
  nombre: string;
  ruc?: string;
  proveedorCfeId?: number | null;
}) => {
  const nombreLimpio = datos.nombre.trim();
  if (!nombreLimpio) throw new Error("El nombre es obligatorio");

  await verificarNombreLibre(nombreLimpio);
  const rucLimpio = normalizarRuc(datos.ruc ?? "") || null;
  if (rucLimpio) await verificarRucLibre(rucLimpio);

  const [emisor] = await db
    .insert(emisores)
    .values({
      nombre: nombreLimpio,
      ruc: rucLimpio,
      proveedorCfeId: datos.proveedorCfeId ?? null,
    })
    .returning();

  revalidarCatalogos();
  return emisor;
});

/**
 * @returns La fila completa del emisor, o null si no existe.
 */
export async function obtenerEmisor(id: number) {
  const [emisor] = await db
    .select()
    .from(emisores)
    .where(eq(emisores.id, id))
    .limit(1);
  return emisor ?? null;
}

/**
 * Mapea un emisor a su proveedor de CFE, creando el proveedor si no existe.
 */
export const guardarProveedorEmisor = accion(async (
  id: number,
  datos: {
    nombre: string;
    urlConsulta: string;
    formato: FormatoProveedorCfe;
    probarSinMapeo?: boolean;
  }
) => {
  const proveedor = desenvolver(await obtenerOCrearProveedorCfe(datos));

  const [emisor] = await db
    .update(emisores)
    .set({ proveedorCfeId: proveedor.id })
    .where(eq(emisores.id, id))
    .returning();

  revalidarCatalogos();
  return emisor;
});

export const editarEmisor = accion(async (
  id: number,
  datos: { nombre: string; ruc?: string; proveedorCfeId?: number | null }
) => {
  const nombreLimpio = datos.nombre.trim();
  if (!nombreLimpio) throw new Error("El nombre es obligatorio");

  await verificarNombreLibre(nombreLimpio, id);
  const rucLimpio = normalizarRuc(datos.ruc ?? "") || null;
  if (rucLimpio) await verificarRucLibre(rucLimpio, id);

  const [emisor] = await db
    .update(emisores)
    .set({
      nombre: nombreLimpio,
      ruc: rucLimpio,
      proveedorCfeId: datos.proveedorCfeId ?? null,
    })
    .where(eq(emisores.id, id))
    .returning();

  revalidarCatalogos();
  return emisor;
});

export const borrarEmisor = accion(async (id: number) => {
  const [enUso] = await db
    .select({ id: gastos.id })
    .from(gastos)
    .where(eq(gastos.emisorId, id))
    .limit(1);
  if (enUso) {
    throw new Error("No se puede borrar: hay gastos cargados con este emisor");
  }

  const [enGastosFijos] = await db
    .select({ nombre: gastosFijos.nombre })
    .from(gastosFijos)
    .where(eq(gastosFijos.emisorId, id))
    .limit(1);
  if (enGastosFijos) {
    throw new Error(
      `No se puede borrar: lo usa el gasto fijo "${enGastosFijos.nombre}"`
    );
  }

  await db.delete(emisores).where(eq(emisores.id, id));
  revalidarCatalogos();
});

/**
 * Fusiona comercios que son el mismo (típicamente uno con RUC, creado por el
 * QR, y otro con el texto del estado de cuenta). En una transacción, todo lo
 * que apunta a los absorbidos pasa al que se conserva: gastos, gastos fijos,
 * comprobantes de la bandeja y alias; el nombre de cada absorbido queda como
 * alias, para que el próximo estado de cuenta con ese texto caiga en el
 * comercio correcto; y si al que queda le faltaba RUC o proveedor de CFE,
 * toma los del absorbido. No recalcula nada: los precios de referencia son
 * por ítem, y el hormiga heredado por ítem y comercio se unifica solo.
 * @returns el comercio que queda y cuántos gastos se movieron
 */
export const combinarEmisores = accion(async (datos: {
  conservarId: number;
  absorberIds: number[];
}): Promise<{ emisor: Emisor; gastosMovidos: number }> => {
  const ids = [datos.conservarId, ...new Set(datos.absorberIds)];
  const filas = db.select().from(emisores).where(inArray(emisores.id, ids)).all();
  const conservar = filas.find((e) => e.id === datos.conservarId);
  const absorber = filas.filter((e) => e.id !== datos.conservarId);
  if (!conservar || absorber.length !== ids.length - 1) {
    throw new Error("Alguno de los comercios ya no existe");
  }
  const problema = problemaParaFusionar(conservar, absorber);
  if (problema) throw new Error(problema);

  const repetidos = comprobantesRepetidos(
    db
      .select({ tipoCfe: gastos.tipoCfe, serie: gastos.serie, numero: gastos.numero })
      .from(gastos)
      .where(inArray(gastos.emisorId, ids))
      .all()
  );
  if (repetidos.length) {
    throw new Error(
      `El comprobante ${repetidos.join(", ")} está cargado en los dos comercios: borrá uno de esos gastos antes de fusionar.`
    );
  }

  const idsAbsorber = absorber.map((e) => e.id);
  const resultado = db.transaction((tx) => {
    const movidos = tx
      .update(gastos)
      .set({ emisorId: conservar.id })
      .where(inArray(gastos.emisorId, idsAbsorber))
      .run().changes;
    tx.update(gastosFijos)
      .set({ emisorId: conservar.id })
      .where(inArray(gastosFijos.emisorId, idsAbsorber))
      .run();
    tx.update(gastosEntrantes)
      .set({ emisorId: conservar.id })
      .where(inArray(gastosEntrantes.emisorId, idsAbsorber))
      .run();
    tx.update(emisorAlias)
      .set({ emisorId: conservar.id })
      .where(inArray(emisorAlias.emisorId, idsAbsorber))
      .run();

    const nuevosAlias = aliasDeFusion(
      conservar,
      absorber,
      tx.select({ alias: emisorAlias.alias }).from(emisorAlias).all().map((a) => a.alias)
    );
    if (nuevosAlias.length) {
      tx.insert(emisorAlias)
        .values(nuevosAlias.map((alias) => ({ emisorId: conservar.id, alias })))
        .onConflictDoNothing()
        .run();
    }

    tx.delete(emisores).where(inArray(emisores.id, idsAbsorber)).run();
    const emisor = tx
      .update(emisores)
      .set(datosDelFusionado(conservar, absorber))
      .where(eq(emisores.id, conservar.id))
      .returning()
      .get();
    return { emisor, gastosMovidos: movidos };
  });

  revalidarCatalogos();
  revalidarBandeja();
  return resultado;
});

/** Los textos de estado de cuenta que se resuelven a este comercio. */
export async function listarAliasEmisor(emisorId: number) {
  return db
    .select({ id: emisorAlias.id, alias: emisorAlias.alias })
    .from(emisorAlias)
    .where(eq(emisorAlias.emisorId, emisorId))
    .orderBy(asc(emisorAlias.alias))
    .all();
}

/**
 * Quita un alias: el próximo estado de cuenta con ese texto vuelve a
 * preguntar a qué comercio va. Es como se deshace un comercio mal elegido.
 */
export const borrarAliasEmisor = accion(async (id: number) => {
  db.delete(emisorAlias).where(eq(emisorAlias.id, id)).run();
  revalidarCatalogos();
});
