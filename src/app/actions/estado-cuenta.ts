"use server";

import { accion } from "@/lib/acciones-server";
import { db } from "@/db";
import {
  gastos,
  emisores,
  estadoCuentaBorrador,
  estadosCuenta,
  movimientosEstadoCuenta,
} from "@/db/schema";
import { asc, desc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { parsearEstadoCuenta } from "@/lib/estado-cuenta";
import { esImporteValido } from "@/lib/formato";
import { interpretarEstadoCuentaConIA, type FuenteIA } from "@/lib/ia-server";
import {
  analizarPdf,
  descartarSinImportar,
  fijarCierre,
  borrarPdfEstadoCuenta,
  type ResultadoAnalisisEstadoCuenta,
} from "@/lib/estado-cuenta-server";
import {
  cotejarMovimientos,
  leerMovimientosBorrador,
  type AnalisisEstadoCuenta,
} from "@/lib/cotejo-estado-cuenta-server";
import * as importacion from "@/lib/importacion-estado-cuenta-server";
import type {
  AsignacionCuota,
  SeleccionImportacion,
} from "@/lib/importacion-estado-cuenta-server";
import { revalidarGastos } from "@/lib/revalidacion";

export async function analizarEstadoCuenta(
  buffer: ArrayBuffer,
  nombreArchivo = "estado-de-cuenta.pdf"
): Promise<ResultadoAnalisisEstadoCuenta> {
  return analizarPdf(buffer, nombreArchivo, false, async (filas) => ({
    movimientos: parsearEstadoCuenta(filas),
  }));
}

export type BorradorEstadoCuenta = { creadoEn: string; movimientos: number };

export async function obtenerBorradorEstadoCuenta(): Promise<BorradorEstadoCuenta | null> {
  const fila = db.select().from(estadoCuentaBorrador).get();
  if (!fila) return null;
  return {
    creadoEn: fila.creadoEn,
    movimientos: leerMovimientosBorrador(fila.movimientosJson).length,
  };
}

/**
 * Vuelve a cruzar los movimientos del borrador contra los gastos y la bandeja
 * de ahora. No lo borra: eso pasa al importar o al descartarlo.
 * @returns null si no hay borrador.
 */
export async function retomarBorradorEstadoCuenta(): Promise<
  (AnalisisEstadoCuenta & { conIA: boolean }) | null
> {
  const fila = db.select().from(estadoCuentaBorrador).get();
  if (!fila) return null;
  const analisis = await cotejarMovimientos(
    leerMovimientosBorrador(fila.movimientosJson),
    fila.estadoCuentaId
  );
  return { ...analisis, estadoCuentaId: fila.estadoCuentaId, conIA: fila.conIA };
}

export const descartarBorradorEstadoCuenta = accion(async () => {
  db.delete(estadoCuentaBorrador).run();
  await descartarSinImportar(null);
  revalidatePath("/estado-cuenta");
});

/**
 * Interpreta un PDF de estado de cuenta con IA (vía para layouts que el
 * parser por coordenadas no entiende) y coteja los movimientos resultantes
 * contra los gastos ya cargados.
 * @param fuente Buffer del PDF.
 * @returns El mismo análisis que `analizarEstadoCuenta`, más `errorIA` si la IA falló y `aviso` si respondió un modelo de respaldo.
 */
export async function analizarEstadoCuentaConIA(
  fuente: { buffer: ArrayBuffer; nombreArchivo?: string }
): Promise<ResultadoAnalisisEstadoCuenta> {
  return analizarPdf(
    fuente.buffer,
    fuente.nombreArchivo ?? "estado-de-cuenta.pdf",
    true,
    async (filas) => {
      const entrada: FuenteIA = {
        tipo: "texto",
        texto: filas.map((f) => f.texto).join("\n"),
      };
      const r = await interpretarEstadoCuentaConIA(entrada);
      if (!r.ok || !r.movimientos) {
        return { error: r.error ?? "La IA no pudo interpretar el PDF" };
      }
      return {
        movimientos: [...r.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha)),
        aviso: r.aviso,
      };
    }
  );
}

/**
 * Fija la fecha de cierre de un estado de cuenta cuyo PDF no la traía y
 * devuelve el análisis cruzado de nuevo. Sin ella no se puede importar.
 */
export const fijarCierreEstadoCuenta = accion(async (estadoCuentaId: number, cierre: string) => {
  if (!Number.isInteger(estadoCuentaId) || typeof cierre !== "string") {
    throw new Error("La fecha de cierre no es válida.");
  }
  const analisis = await fijarCierre(estadoCuentaId, cierre);
  revalidatePath("/estado-cuenta");
  return analisis;
});

/**
 * Importa las líneas elegidas de un estado de cuenta como gastos y deja
 * registrado el estado de cuenta con su PDF. Ver `importarMovimientos` en
 * `lib/estado-cuenta-server.ts`: qué gasto corresponde a cada línea se vuelve a
 * calcular del lado del servidor, no viene del navegador.
 */
export const importarMovimientos = accion(async (
  seleccion: SeleccionImportacion[],
  estadoCuentaId?: number,
  asignaciones: AsignacionCuota[] = []
) => {
  if (!Array.isArray(seleccion) || !Array.isArray(asignaciones)) {
    throw new Error("La selección a importar llegó incompleta. Recargá la página y probá de nuevo.");
  }
  if (estadoCuentaId !== undefined && !Number.isInteger(estadoCuentaId)) {
    throw new Error("El estado de cuenta a importar no es válido.");
  }
  const sinImporte = seleccion.findIndex((l) => !esImporteValido(l?.montoPesos));
  if (sinImporte !== -1) {
    const descripcion = seleccion[sinImporte]?.descripcion;
    throw new Error(
      `El importe de ${typeof descripcion === "string" ? `"${descripcion}"` : "una línea"} no es válido: tiene que ser mayor que cero y con dos decimales a lo sumo.`
    );
  }
  const resultado = await importacion.importarMovimientos(seleccion, estadoCuentaId, asignaciones);
  revalidarGastos();
  revalidatePath("/estado-cuenta", "layout");
  return resultado;
});

const COLUMNAS_REGISTRO = {
  id: estadosCuenta.id,
  nombreArchivo: estadosCuenta.nombreArchivo,
  archivo: estadosCuenta.archivo,
  subidoEn: estadosCuenta.subidoEn,
  importadoEn: estadosCuenta.importadoEn,
  conIA: estadosCuenta.conIA,
  banco: estadosCuenta.banco,
  cierre: estadosCuenta.cierre,
  vencimiento: estadosCuenta.vencimiento,
  desde: estadosCuenta.desde,
  hasta: estadosCuenta.hasta,
  pagoContadoPesos: estadosCuenta.pagoContadoPesos,
  pagoContadoUsd: estadosCuenta.pagoContadoUsd,
  pagoMinimoPesos: estadosCuenta.pagoMinimoPesos,
  pagoMinimoUsd: estadosCuenta.pagoMinimoUsd,
  tarjeta: estadosCuenta.tarjeta,
};

export type EstadoCuentaRegistrado = Omit<
  typeof estadosCuenta.$inferSelect,
  "movimientosJson" | "hash"
>;

export type ResumenEstadoCuentaRegistrado = EstadoCuentaRegistrado & {
  movimientos: number;
  importados: number;
};

export async function listarEstadosCuenta(): Promise<ResumenEstadoCuentaRegistrado[]> {
  return db
    .select({
      ...COLUMNAS_REGISTRO,
      movimientos: sql<number>`count(${movimientosEstadoCuenta.id})`,
      importados: sql<number>`coalesce(sum(${movimientosEstadoCuenta.tipo} = 'importado'), 0)`,
    })
    .from(estadosCuenta)
    .leftJoin(
      movimientosEstadoCuenta,
      eq(movimientosEstadoCuenta.estadoCuentaId, estadosCuenta.id)
    )
    .where(sql`${estadosCuenta.importadoEn} is not null`)
    .groupBy(estadosCuenta.id)
    .orderBy(desc(estadosCuenta.cierre), desc(estadosCuenta.hasta))
    .all();
}

export type MovimientoDelRegistro = typeof movimientosEstadoCuenta.$inferSelect & {
  emisor: string | null;
};

export async function obtenerEstadoCuenta(id: number) {
  const estado: EstadoCuentaRegistrado | undefined = db
    .select(COLUMNAS_REGISTRO)
    .from(estadosCuenta)
    .where(eq(estadosCuenta.id, id))
    .get();
  if (!estado || !estado.importadoEn) return null;

  const movimientos: MovimientoDelRegistro[] = db
    .select({
      movimiento: movimientosEstadoCuenta,
      emisor: emisores.nombre,
    })
    .from(movimientosEstadoCuenta)
    .leftJoin(gastos, eq(gastos.id, movimientosEstadoCuenta.gastoId))
    .leftJoin(emisores, eq(emisores.id, gastos.emisorId))
    .where(eq(movimientosEstadoCuenta.estadoCuentaId, id))
    .orderBy(asc(movimientosEstadoCuenta.fecha), asc(movimientosEstadoCuenta.id))
    .all()
    .map(({ movimiento, emisor }) => ({ ...movimiento, emisor }));

  return { estado, movimientos };
}

/**
 * Saca un estado de cuenta del registro y borra su PDF. Los gastos que se
 * importaron desde él quedan: son gastos como cualquier otro.
 */
export const borrarEstadoCuenta = accion(async (id: number) => {
  const fila = db
    .select({ archivo: estadosCuenta.archivo })
    .from(estadosCuenta)
    .where(eq(estadosCuenta.id, id))
    .get();
  if (!fila) return;
  db.delete(estadosCuenta).where(eq(estadosCuenta.id, id)).run();
  await borrarPdfEstadoCuenta(fila.archivo);
  revalidatePath("/estado-cuenta", "layout");
});
