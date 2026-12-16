import "server-only";

import { and, count, desc, eq, inArray, lt, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  conversacionesIA,
  mensajesIA,
  registroChat,
  registroChatPasos,
} from "@/db/schema";
import type { PasoRegistroChat, TurnoRegistroChat } from "@/db/tipos";

const DIAS_RETENCION = 30;
const MAX_TURNOS_LISTA = 100;

/**
 * Un mensaje de la conversación tal como se mandó en el turno. Los del
 * historial van por `mensajeId`; la pregunta del turno lleva su `contenido`.
 * `recortado` si `podarHistorial` lo mandó truncado.
 */
export type MensajeEnviado = {
  mensajeId: number | null;
  rol: "user" | "assistant";
  tokensEstimados: number;
  recortado?: boolean;
  contenido?: string;
};

/** Un mensaje enviado con su texto: `null` si el mensaje ya no existe. */
export type MensajeEnviadoLeido = Omit<MensajeEnviado, "contenido"> & {
  contenido: string | null;
};

export type PasoNuevo = Omit<
  typeof registroChatPasos.$inferInsert,
  "id" | "registroId" | "orden"
>;

export type CierreTurno = {
  resultado: "ok" | "error";
  error?: string;
  mensajeRespuestaId?: number;
  modeloRespuesta?: string;
  vueltas: number;
  tokensEstimados: number;
  tokensEntrada?: number;
  tokensSalida?: number;
  duracionMs: number;
};

/**
 * Lo que se escribe en el registro durante un turno. Registrar nunca rompe el
 * chat: cada escritura que falla se loguea en consola y el turno sigue, y si
 * no se pudo abrir el turno, los pasos y el cierre no hacen nada.
 */
export type RegistroTurno = {
  id: number | null;
  paso: (paso: PasoNuevo) => void;
  cerrar: (cierre: CierreTurno) => void;
};

/**
 * Abre el registro de un turno y poda los de más de 30 días.
 * @param datos conversación, modelo y pregunta (sin el reporte adjunto)
 */
export function abrirTurno(datos: {
  conversacionId: number;
  modelo: string;
  pregunta: string;
  conAdjunto: boolean;
  enviado: MensajeEnviado[];
  tokensFijos: number;
}): RegistroTurno {
  const id = sinRomper("abrir el turno", () => {
    const ahora = new Date();
    const limite = new Date(ahora.getTime() - DIAS_RETENCION * 86_400_000);
    db.delete(registroChat)
      .where(lt(registroChat.inicio, limite.toISOString()))
      .run();
    return db
      .insert(registroChat)
      .values({
        ...datos,
        enviado: JSON.stringify(datos.enviado),
        inicio: ahora.toISOString(),
      })
      .returning({ id: registroChat.id })
      .get().id;
  });

  let orden = 0;
  return {
    id,
    paso(paso) {
      if (id === null) return;
      orden += 1;
      const n = orden;
      sinRomper("agregar un paso", () =>
        db.insert(registroChatPasos).values({ ...paso, registroId: id, orden: n }).run(),
      );
    },
    cerrar(cierre) {
      if (id === null) return;
      sinRomper("cerrar el turno", () =>
        db.update(registroChat).set(cierre).where(eq(registroChat.id, id)).run(),
      );
    },
  };
}

function sinRomper<T>(que: string, hacer: () => T): T | null {
  try {
    return hacer();
  } catch (e) {
    console.error(`No se pudo ${que} en el registro del chat`, e);
    return null;
  }
}

/**
 * Los turnos más recientes del registro.
 * @param filtros conversación y si mostrar sólo los que fallaron
 * @returns hasta 100 turnos, los más nuevos primero, y cuántos hay en total
 */
export function listarRegistroChat(filtros: {
  conversacionId?: number;
  soloErrores?: boolean;
}): { turnos: TurnoRegistroChat[]; total: number } {
  const condiciones: SQL[] = [];
  if (filtros.conversacionId !== undefined) {
    condiciones.push(eq(registroChat.conversacionId, filtros.conversacionId));
  }
  if (filtros.soloErrores) condiciones.push(eq(registroChat.resultado, "error"));
  const donde = condiciones.length > 0 ? and(...condiciones) : undefined;

  const turnos = db
    .select({ turno: registroChat, conversacionTitulo: conversacionesIA.titulo })
    .from(registroChat)
    .innerJoin(conversacionesIA, eq(conversacionesIA.id, registroChat.conversacionId))
    .where(donde)
    .orderBy(desc(registroChat.id))
    .limit(MAX_TURNOS_LISTA)
    .all()
    .map((f) => ({ ...f.turno, conversacionTitulo: f.conversacionTitulo }));
  const total = db.select({ n: count() }).from(registroChat).where(donde).get()?.n ?? 0;
  return { turnos, total };
}

/**
 * @param id id del turno
 * @returns el turno con sus pasos en orden y los mensajes que se mandaron, con
 * el texto de los del historial leído de `mensajesIA`; null si no existe (o ya se podó)
 */
export function obtenerTurnoRegistro(id: number):
  | (TurnoRegistroChat & {
      pasos: PasoRegistroChat[];
      mensajesEnviados: MensajeEnviadoLeido[];
    })
  | null {
  const fila = db
    .select({ turno: registroChat, conversacionTitulo: conversacionesIA.titulo })
    .from(registroChat)
    .innerJoin(conversacionesIA, eq(conversacionesIA.id, registroChat.conversacionId))
    .where(eq(registroChat.id, id))
    .get();
  if (!fila) return null;
  const pasos = db
    .select()
    .from(registroChatPasos)
    .where(eq(registroChatPasos.registroId, id))
    .orderBy(registroChatPasos.orden)
    .all();
  return {
    ...fila.turno,
    conversacionTitulo: fila.conversacionTitulo,
    pasos,
    mensajesEnviados: conContenido(leerEnviado(fila.turno.enviado)),
  };
}

function leerEnviado(json: string | null): MensajeEnviado[] {
  if (!json) return [];
  try {
    const leido: unknown = JSON.parse(json);
    return Array.isArray(leido) ? (leido as MensajeEnviado[]) : [];
  } catch {
    return [];
  }
}

function conContenido(
  enviados: MensajeEnviado[],
): MensajeEnviadoLeido[] {
  const ids = enviados.flatMap((m) => (m.mensajeId === null ? [] : [m.mensajeId]));
  const textos = new Map(
    ids.length === 0
      ? []
      : db
          .select({ id: mensajesIA.id, contenido: mensajesIA.contenido })
          .from(mensajesIA)
          .where(inArray(mensajesIA.id, ids))
          .all()
          .map((m) => [m.id, m.contenido]),
  );
  return enviados.map((m) => ({
    ...m,
    contenido:
      m.contenido ?? (m.mensajeId === null ? null : (textos.get(m.mensajeId) ?? null)),
  }));
}

/** @returns cuántos turnos se borraron */
export function vaciarRegistro(): number {
  return db.delete(registroChat).run().changes;
}
