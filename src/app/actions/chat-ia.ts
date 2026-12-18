"use server";

import { accion } from "@/lib/acciones-server";
import { revalidatePath } from "next/cache";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversacionesIA } from "@/db/schema";
import type { CanalChat } from "@/db/tipos";
import { leerProveedorIA, leerTpmEfectivo } from "@/lib/config-server";
import { vaciarRegistro } from "@/lib/registro-chat-server";
import { estadoCuota, type EstadoCuota } from "@/lib/limitador-ia";
import {
  configDe,
  esProveedorValido,
  type ProveedorIA,
} from "@/lib/proveedores-ia";
import { limiteContexto } from "@/lib/chat-ia";
import { listarAdjuntos, type ResumenAdjunto } from "@/lib/adjuntos-chat-server";
import * as dominio from "@/lib/chat-turno-server";
import {
  LARGO_MAX_TITULO,
  mensajesVivos,
  type MensajeChat,
  type ResultadoMensaje,
} from "@/lib/chat-turno-server";

export type { MensajeChat, ResultadoMensaje };

export type ResumenConversacion = {
  id: number;
  titulo: string;
  proveedor: string;
  modelo: string;
  canal: CanalChat;
  actualizadaEn: string;
};

export type ConversacionCompleta = {
  id: number;
  titulo: string;
  proveedor: ProveedorIA;
  modelo: string;
  creadaEn: string;
  actualizadaEn: string;
  mensajes: MensajeChat[];
  tokensContexto: number;
  limiteContexto: number;
  avisoChat?: string;
  cuota: EstadoCuota;
  adjuntoPendiente: ResumenAdjunto | null;
  adjuntosPrevios: ResumenAdjunto[];
};

export async function listarConversaciones(): Promise<ResumenConversacion[]> {
  return db
    .select({
      id: conversacionesIA.id,
      titulo: conversacionesIA.titulo,
      proveedor: conversacionesIA.proveedor,
      modelo: conversacionesIA.modelo,
      canal: conversacionesIA.canal,
      actualizadaEn: conversacionesIA.actualizadaEn,
    })
    .from(conversacionesIA)
    .orderBy(desc(conversacionesIA.actualizadaEn));
}

/**
 * @param id Id de la conversación.
 * @returns La conversación completa con mensajes, cuota y adjuntos, o null si no existe.
 */
export async function obtenerConversacion(
  id: number,
): Promise<ConversacionCompleta | null> {
  if (!Number.isInteger(id)) return null;

  const [conv] = await db
    .select()
    .from(conversacionesIA)
    .where(eq(conversacionesIA.id, id))
    .limit(1);
  if (!conv) return null;

  const mensajes = await mensajesVivos(id);

  const proveedor: ProveedorIA = esProveedorValido(conv.proveedor)
    ? conv.proveedor
    : await leerProveedorIA();

  const limite = limiteContexto(
    proveedor,
    await leerTpmEfectivo(proveedor, conv.modelo),
  );
  const adjuntos = await listarAdjuntos(id, limite);

  return {
    id: conv.id,
    titulo: conv.titulo,
    proveedor,
    modelo: conv.modelo,
    creadaEn: conv.creadaEn,
    actualizadaEn: conv.actualizadaEn,
    mensajes,
    tokensContexto: mensajes.reduce((acc, m) => acc + m.tokensEstimados, 0),
    limiteContexto: limite,
    avisoChat: configDe(proveedor).avisoChat,
    cuota: await estadoCuota(proveedor, conv.modelo, 0),
    adjuntoPendiente: adjuntos.find((a) => a.pendiente)?.resumen ?? null,
    adjuntosPrevios: adjuntos
      .filter((a) => !a.pendiente)
      .map((a) => a.resumen),
  };
}

/**
 * Crea una conversación nueva con el proveedor y el modelo elegidos.
 * @param eleccion Proveedor y modelo a fijar para esta conversación; sin esto,
 *   el proveedor activo y su modelo de Ajustes.
 * @returns El id de la conversación creada.
 */
export const crearConversacion = accion(async (eleccion?: {
  proveedor?: string;
  modelo?: string;
}): Promise<number> => {
  const id = await dominio.crearConversacion({
    proveedor: eleccion?.proveedor,
    modelo: eleccion?.modelo,
  });
  revalidatePath("/reportes/asistente");
  return id;
});

export const renombrarConversacion = accion(async (id: number, titulo: string) => {
  const limpio = titulo.trim().slice(0, LARGO_MAX_TITULO);
  if (!limpio) throw new Error("El título no puede estar vacío");

  await db
    .update(conversacionesIA)
    .set({ titulo: limpio })
    .where(eq(conversacionesIA.id, id));
  revalidatePath("/reportes/asistente");
});

export const borrarConversacion = accion(async (id: number) => {
  await db.delete(conversacionesIA).where(eq(conversacionesIA.id, id));
  revalidatePath("/reportes/asistente");
  revalidatePath("/reportes/asistente/registro");
});

/** @returns cuántos turnos se borraron del registro del chat */
export const vaciarRegistroChat = accion(async () => {
  const borrados = vaciarRegistro();
  revalidatePath("/reportes/asistente/registro");
  return borrados;
});

/**
 * Envía un mensaje del usuario a la conversación y guarda la respuesta del modelo.
 * @param conversacionId Conversación destino.
 * @param contenido Texto del mensaje.
 * @param adjuntoId Id del reporte preparado a concatenar antes de la pregunta.
 * @returns El mensaje y la respuesta guardados, o el error si algo falló.
 */
export async function enviarMensaje(
  conversacionId: number,
  contenido: string,
  adjuntoId?: number,
): Promise<ResultadoMensaje> {
  const r = await dominio.responderPregunta(conversacionId, contenido, adjuntoId);
  if (r.ok) revalidatePath("/reportes/asistente");
  return r;
}
