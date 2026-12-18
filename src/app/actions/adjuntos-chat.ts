"use server";

import { accion } from "@/lib/acciones-server";
import { revalidatePath } from "next/cache";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversacionesIA, reportesAdjuntos } from "@/db/schema";
import { exportarReporteJSON } from "@/app/actions/reportes";
import type { FiltrosReporte } from "@/db/tipos";
import { leerProveedorIA, leerTpmEfectivo } from "@/lib/config-server";
import { configDe, esProveedorValido, type ProveedorIA } from "@/lib/proveedores-ia";
import { estimarTokensMensaje, limiteContexto } from "@/lib/chat-ia";
import { crearConversacion } from "@/lib/chat-turno-server";
import {
  describirRecorte,
  descartarPendiente,
  podarAdjuntos,
  type ResumenAdjunto,
} from "@/lib/adjuntos-chat-server";

export type DestinoAnalisis =
  | { tipo: "nueva"; proveedor?: string; modelo?: string }
  | { tipo: "existente"; conversacionId: number };

export type DestinoPosible = {
  id: number;
  titulo: string;
  modelo: string;
  proveedorNombre: string;
  actualizadaEn: string;
  tokensReporte: number;
  entra: boolean;
};

/**
 * Calcula, para el reporte que se está por exportar desde /reportes, cuánto
 * ocuparía en cada conversación existente. Las de un proveedor que la app ya no
 * tiene no se ofrecen: se pueden leer, pero no seguir.
 * @param filtros Filtros del reporte a exportar.
 * @returns La etiqueta del recorte, su tamaño en caracteres y en qué conversaciones entra.
 */
export async function destinosParaReporte(filtros: FiltrosReporte): Promise<{
  etiqueta: string;
  caracteresReporte: number;
  conversaciones: DestinoPosible[];
}> {
  const json = await exportarReporteJSON(filtros);
  const filas = await db
    .select()
    .from(conversacionesIA)
    .orderBy(desc(conversacionesIA.actualizadaEn));

  const tokensReporte = estimarTokensMensaje(json);
  const continuables = filas.flatMap((c) =>
    esProveedorValido(c.proveedor) ? [{ ...c, proveedor: c.proveedor }] : [],
  );
  const conversaciones = await Promise.all(
    continuables.map(async (c): Promise<DestinoPosible> => {
      const limite = limiteContexto(
        c.proveedor,
        await leerTpmEfectivo(c.proveedor, c.modelo),
      );
      return {
        id: c.id,
        titulo: c.titulo,
        modelo: c.modelo,
        proveedorNombre: configDe(c.proveedor).nombre,
        actualizadaEn: c.actualizadaEn,
        tokensReporte,
        entra: tokensReporte <= limite,
      };
    }),
  );

  return {
    etiqueta: await describirRecorte(filtros),
    caracteresReporte: json.length,
    conversaciones,
  };
}

/**
 * Genera el reporte y lo deja como adjunto pendiente en una conversación,
 * nueva o existente.
 * @param filtros Filtros del reporte a exportar.
 * @param destino Conversación nueva o existente donde adjuntarlo.
 * @returns El id de la conversación y el resumen del adjunto creado.
 */
export const prepararReporteParaChat = accion(async (
  filtros: FiltrosReporte,
  destino: DestinoAnalisis,
): Promise<{ conversacionId: number; adjunto: ResumenAdjunto }> => {
  const conversacionId =
    destino.tipo === "nueva"
      ? await crearConversacion({
          proveedor: destino.proveedor,
          modelo: destino.modelo,
        })
      : destino.conversacionId;

  const [conv] = await db
    .select()
    .from(conversacionesIA)
    .where(eq(conversacionesIA.id, conversacionId))
    .limit(1);
  if (!conv) throw new Error("La conversación no existe");

  const proveedor: ProveedorIA = esProveedorValido(conv.proveedor)
    ? conv.proveedor
    : await leerProveedorIA();

  const json = await exportarReporteJSON(filtros);
  const ahora = new Date().toISOString();

  await descartarPendiente(conversacionId);

  const [fila] = await db
    .insert(reportesAdjuntos)
    .values({
      conversacionId,
      json,
      etiqueta: await describirRecorte(filtros),
      filtros: JSON.stringify(filtros),
      tokensEstimados: estimarTokensMensaje(json),
      pendiente: true,
      creadoEn: ahora,
    })
    .returning();

  await podarAdjuntos(conversacionId);
  revalidatePath("/reportes/asistente");

  return {
    conversacionId,
    adjunto: {
      id: fila.id,
      etiqueta: fila.etiqueta,
      tokensEstimados: fila.tokensEstimados,
      creadoEn: fila.creadoEn,
      usadoEn: null,
      excedeContexto:
        fila.tokensEstimados >
        limiteContexto(
          proveedor,
          await leerTpmEfectivo(proveedor, conv.modelo),
        ),
    },
  };
});

/**
 * Vuelve a poner como pendiente un reporte ya usado en el hilo, sin regenerarlo.
 * @param adjuntoId Id del adjunto a reutilizar.
 * @returns El resumen del adjunto, ahora marcado como pendiente.
 */
export const reutilizarAdjunto = accion(async (
  adjuntoId: number,
): Promise<ResumenAdjunto> => {
  const [fila] = await db
    .select({
      id: reportesAdjuntos.id,
      conversacionId: reportesAdjuntos.conversacionId,
      etiqueta: reportesAdjuntos.etiqueta,
      tokensEstimados: reportesAdjuntos.tokensEstimados,
      creadoEn: reportesAdjuntos.creadoEn,
      usadoEn: reportesAdjuntos.usadoEn,
    })
    .from(reportesAdjuntos)
    .where(eq(reportesAdjuntos.id, adjuntoId))
    .limit(1);
  if (!fila) throw new Error("El reporte adjunto ya no existe");

  await descartarPendiente(fila.conversacionId);
  await db
    .update(reportesAdjuntos)
    .set({ pendiente: true })
    .where(eq(reportesAdjuntos.id, adjuntoId));
  revalidatePath("/reportes/asistente");

  const [conv] = await db
    .select({
      proveedor: conversacionesIA.proveedor,
      modelo: conversacionesIA.modelo,
    })
    .from(conversacionesIA)
    .where(eq(conversacionesIA.id, fila.conversacionId))
    .limit(1);
  const proveedor: ProveedorIA =
    conv && esProveedorValido(conv.proveedor)
      ? conv.proveedor
      : await leerProveedorIA();

  return {
    id: fila.id,
    etiqueta: fila.etiqueta,
    tokensEstimados: fila.tokensEstimados,
    creadoEn: fila.creadoEn,
    usadoEn: fila.usadoEn,
    excedeContexto:
      fila.tokensEstimados >
      limiteContexto(
        proveedor,
        await leerTpmEfectivo(proveedor, conv?.modelo ?? ""),
      ),
  };
});

export const descartarAdjuntoPendiente = accion(async (conversacionId: number) => {
  await descartarPendiente(conversacionId);
  revalidatePath("/reportes/asistente");
});
