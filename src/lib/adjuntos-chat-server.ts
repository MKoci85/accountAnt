import "server-only";

import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db";
import { categorias, emisores, reportesAdjuntos } from "@/db/schema";
import type { FiltrosReporte } from "@/db/tipos";

export type ResumenAdjunto = {
  id: number;
  etiqueta: string;
  tokensEstimados: number;
  creadoEn: string;
  usadoEn: string | null;
  excedeContexto: boolean;
};

const MAX_ADJUNTOS_USADOS = 5;

/**
 * Los reportes adjuntos de una conversación, del más nuevo al más viejo, con
 * si entran en el contexto de su modelo.
 */
export async function listarAdjuntos(
  conversacionId: number,
  limiteContextoConversacion: number,
): Promise<{ pendiente: boolean; resumen: ResumenAdjunto }[]> {
  const filas = await db
    .select({
      id: reportesAdjuntos.id,
      etiqueta: reportesAdjuntos.etiqueta,
      tokensEstimados: reportesAdjuntos.tokensEstimados,
      creadoEn: reportesAdjuntos.creadoEn,
      usadoEn: reportesAdjuntos.usadoEn,
      pendiente: reportesAdjuntos.pendiente,
    })
    .from(reportesAdjuntos)
    .where(eq(reportesAdjuntos.conversacionId, conversacionId))
    .orderBy(desc(reportesAdjuntos.id));

  return filas.map(({ pendiente, ...fila }) => ({
    pendiente,
    resumen: {
      ...fila,
      excedeContexto: fila.tokensEstimados > limiteContextoConversacion,
    },
  }));
}

/**
 * Saca el adjunto pendiente: si nunca se mandó se borra (no está copiado en
 * ningún mensaje); si ya se había usado, sólo deja de estar pendiente.
 */
export async function descartarPendiente(conversacionId: number) {
  const pendientes = and(
    eq(reportesAdjuntos.conversacionId, conversacionId),
    eq(reportesAdjuntos.pendiente, true),
  );
  await db
    .delete(reportesAdjuntos)
    .where(and(pendientes, isNull(reportesAdjuntos.usadoEn)));
  await db.update(reportesAdjuntos).set({ pendiente: false }).where(pendientes);
}

/** Deja sólo los últimos adjuntos ya usados de la conversación. */
export async function podarAdjuntos(conversacionId: number) {
  const usados = await db
    .select({ id: reportesAdjuntos.id })
    .from(reportesAdjuntos)
    .where(
      and(
        eq(reportesAdjuntos.conversacionId, conversacionId),
        isNotNull(reportesAdjuntos.usadoEn),
      ),
    )
    .orderBy(desc(reportesAdjuntos.id));

  const sobrantes = usados.slice(MAX_ADJUNTOS_USADOS).map((f) => f.id);
  if (sobrantes.length) {
    await db
      .delete(reportesAdjuntos)
      .where(inArray(reportesAdjuntos.id, sobrantes));
  }
}

const FECHA_ABIERTA = "1900-01-01";

/** La etiqueta humana del recorte de un reporte: período, categorías, comercios. */
export async function describirRecorte(filtros: FiltrosReporte): Promise<string> {
  const fecha = (iso: string) => {
    const [anio, mes, dia] = iso.split("-");
    return `${dia}/${mes}/${anio.slice(2)}`;
  };
  const partes = [
    filtros.desde <= FECHA_ABIERTA
      ? `Todo hasta ${fecha(filtros.hasta)}`
      : `${fecha(filtros.desde)} – ${fecha(filtros.hasta)}`,
  ];

  if (filtros.categoriaIds?.length) {
    const filas = await db
      .select({ nombre: categorias.nombre })
      .from(categorias)
      .where(inArray(categorias.id, filtros.categoriaIds));
    partes.push(
      filas.length === 1 ? filas[0].nombre : `${filas.length} categorías`,
    );
  }
  if (filtros.emisorIds?.length) {
    const filas = await db
      .select({ nombre: emisores.nombre })
      .from(emisores)
      .where(inArray(emisores.id, filtros.emisorIds));
    partes.push(
      filas.length === 1 ? filas[0].nombre : `${filas.length} comercios`,
    );
  }

  return partes.join(" · ");
}
