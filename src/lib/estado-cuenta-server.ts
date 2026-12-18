import "server-only";

import { db } from "@/db";
import { estadoCuentaBorrador, estadosCuenta } from "@/db/schema";
import { createHash } from "node:crypto";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { extraerFilasPdf, type FilaPdf } from "@/lib/pdf";
import {
  mismoEstadoCuenta,
  parsearCabeceraEstadoCuenta,
  problemaConCierre,
  separarDescuentos,
  type MovimientoEstadoCuenta,
} from "@/lib/estado-cuenta";
import { hoyISO } from "@/lib/formato";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  ANALISIS_VACIO,
  cotejarMovimientos,
  leerMovimientosBorrador,
  type AnalisisEstadoCuenta,
} from "@/lib/cotejo-estado-cuenta-server";

/**
 * Un análisis recién hecho: con qué se leyó y, si corresponde, qué avisar
 * (un modelo de respaldo, o que se usó la lectura ya registrada).
 */
export type ResultadoAnalisisEstadoCuenta = AnalisisEstadoCuenta & {
  conIA: boolean;
  errorIA?: string;
  aviso?: string;
};

type LecturaPdf =
  | { movimientos: MovimientoEstadoCuenta[]; aviso?: string }
  | { error: string };

/**
 * Lee un PDF, lo registra y lo coteja. Un PDF del que no sale ninguna compra
 * no toca nada: ni el registro ni el borrador que hubiera, igual que una
 * lectura con IA que falló. Un PDF que ya se importó no se vuelve a leer: se
 * coteja la lectura con la que se importó, para que el registro no cambie por
 * una lectura que quizás nunca se importe (y no se pague de nuevo la IA). Lo
 * mismo con un PDF distinto del mismo estado de cuenta, que se reconoce por
 * sus líneas una vez leído.
 * @param leer la lectura propiamente dicha, sobre las filas del PDF
 */
export async function analizarPdf(
  buffer: ArrayBuffer,
  nombreArchivo: string,
  conIA: boolean,
  leer: (filas: FilaPdf[]) => Promise<LecturaPdf>
): Promise<ResultadoAnalisisEstadoCuenta> {
  const pdf = Buffer.from(buffer.slice(0));
  const hash = createHash("sha256").update(pdf).digest("hex");

  const importado = db
    .select({
      id: estadosCuenta.id,
      archivo: estadosCuenta.archivo,
      conIA: estadosCuenta.conIA,
      movimientosJson: estadosCuenta.movimientosJson,
    })
    .from(estadosCuenta)
    .where(and(eq(estadosCuenta.hash, hash), isNotNull(estadosCuenta.importadoEn)))
    .get();
  if (importado) {
    await asegurarPdf(importado.id, importado.archivo, pdf);
    return {
      ...(await cotejarYGuardarBorrador(
        leerMovimientosBorrador(importado.movimientosJson),
        importado.conIA,
        importado.id
      )),
      conIA: importado.conIA,
      aviso:
        "Este estado de cuenta ya estaba en el registro: se usó la lectura con la que se importó. Para leerlo de nuevo, quitalo del registro y volvé a subirlo.",
    };
  }

  const filas = await extraerFilasPdf(buffer);
  const lectura = await leer(filas);
  if ("error" in lectura) {
    return { ...ANALISIS_VACIO, conIA, errorIA: lectura.error };
  }
  if (!separarDescuentos(lectura.movimientos).compras.length) {
    return { ...ANALISIS_VACIO, conIA, aviso: lectura.aviso };
  }

  const mismo = estadoYaImportado(lectura.movimientos);
  if (mismo) {
    return {
      ...(await cotejarYGuardarBorrador(
        leerMovimientosBorrador(mismo.movimientosJson),
        mismo.conIA,
        mismo.id
      )),
      conIA: mismo.conIA,
      aviso: `Este estado de cuenta ya estaba en el registro, subido en otro PDF ("${mismo.nombreArchivo}"): se usó la lectura con la que se importó, para no cargar sus líneas dos veces. Si de verdad es otro, quitá ese del registro y volvé a subir éste.`,
    };
  }

  const estadoCuentaId = await registrarEstadoCuenta({
    pdf,
    hash,
    nombreArchivo,
    filas,
    movimientos: lectura.movimientos,
    conIA,
  });
  return {
    ...(await cotejarYGuardarBorrador(lectura.movimientos, conIA, estadoCuentaId)),
    conIA,
    aviso: lectura.aviso,
  };
}

/**
 * Fija la fecha de cierre de un estado de cuenta cuyo PDF no la traía, y lo
 * vuelve a cruzar: con el cierre cada cuota pasa a su fecha, y eso cambia con
 * qué gastos puede coincidir. Uno ya importado con su cierre no se toca.
 * @throws si la fecha no puede ser la de este estado de cuenta (`problemaConCierre`)
 */
export async function fijarCierre(
  estadoCuentaId: number,
  cierre: string
): Promise<ResultadoAnalisisEstadoCuenta> {
  const fila = db
    .select({
      cierre: estadosCuenta.cierre,
      importadoEn: estadosCuenta.importadoEn,
      conIA: estadosCuenta.conIA,
      movimientosJson: estadosCuenta.movimientosJson,
    })
    .from(estadosCuenta)
    .where(eq(estadosCuenta.id, estadoCuentaId))
    .get();
  if (!fila) {
    throw new Error("Este estado de cuenta ya no está en el registro: volvé a subir el PDF.");
  }
  if (fila.cierre !== null && fila.importadoEn !== null) {
    throw new Error("Este estado de cuenta ya se importó con su fecha de cierre.");
  }
  const movimientos = leerMovimientosBorrador(fila.movimientosJson);
  const problema = problemaConCierre(movimientos, cierre, hoyISO());
  if (problema) throw new Error(problema);

  db.update(estadosCuenta)
    .set({ cierre })
    .where(eq(estadosCuenta.id, estadoCuentaId))
    .run();
  return {
    ...(await cotejarYGuardarBorrador(movimientos, fila.conIA, estadoCuentaId)),
    conIA: fila.conIA,
  };
}

/**
 * El estado de cuenta ya importado que es el mismo que esta lectura aunque
 * venga en otro PDF (`mismoEstadoCuenta`), o null.
 */
function estadoYaImportado(movimientos: MovimientoEstadoCuenta[]) {
  const importados = db
    .select({
      id: estadosCuenta.id,
      nombreArchivo: estadosCuenta.nombreArchivo,
      conIA: estadosCuenta.conIA,
      movimientosJson: estadosCuenta.movimientosJson,
    })
    .from(estadosCuenta)
    .where(isNotNull(estadosCuenta.importadoEn))
    .all();
  return (
    importados.find((e) =>
      mismoEstadoCuenta(leerMovimientosBorrador(e.movimientosJson), movimientos)
    ) ?? null
  );
}

/** Guarda el PDF de una fila del registro que todavía no lo tiene en disco. */
async function asegurarPdf(id: number, archivo: string | null, pdf: Buffer) {
  if (archivo) return;
  const guardado = await guardarPdfEstadoCuenta(id, pdf);
  if (guardado) {
    db.update(estadosCuenta)
      .set({ archivo: guardado })
      .where(eq(estadosCuenta.id, id))
      .run();
  }
}

/**
 * Da de alta (o actualiza, si es el mismo archivo todavía sin importar) la
 * fila del registro y guarda el PDF. Un PDF sin fecha de cierre no borra la
 * que el usuario ya ingresó a mano (`fijarCierre`) al subirlo de nuevo.
 * @param datos.pdf una copia del archivo tomada antes de leerlo: pdf.js
 * transfiere el ArrayBuffer que recibe y lo deja vacío
 * @returns el id de la fila
 */
async function registrarEstadoCuenta(datos: {
  pdf: Buffer;
  hash: string;
  nombreArchivo: string;
  filas: FilaPdf[];
  movimientos: MovimientoEstadoCuenta[];
  conIA: boolean;
}): Promise<number> {
  const { pdf } = datos;
  const cabecera = parsearCabeceraEstadoCuenta(datos.filas);
  const fechas = datos.movimientos.map((m) => m.fecha).sort();
  const valores = {
    nombreArchivo: datos.nombreArchivo,
    conIA: datos.conIA,
    banco: cabecera.banco,
    cierre: cabecera.cierre,
    vencimiento: cabecera.vencimiento,
    desde: fechas[0],
    hasta: fechas[fechas.length - 1],
    pagoContadoPesos: cabecera.pagoContado.pesos,
    pagoContadoUsd: cabecera.pagoContado.usd,
    pagoMinimoPesos: cabecera.pagoMinimo.pesos,
    pagoMinimoUsd: cabecera.pagoMinimo.usd,
    tarjeta: cabecera.tarjeta,
    movimientosJson: JSON.stringify(datos.movimientos),
  };
  const { cierre, ...sinCierre } = valores;
  const fila = db
    .insert(estadosCuenta)
    .values({
      hash: datos.hash,
      subidoEn: new Date().toISOString(),
      ...valores,
    })
    .onConflictDoUpdate({
      target: estadosCuenta.hash,
      set: cierre === null ? sinCierre : valores,
    })
    .returning()
    .get();

  await asegurarPdf(fila.id, fila.archivo, pdf);
  return fila.id;
}

/**
 * Borra los análisis que nunca se importaron, salvo el indicado: subir un
 * estado de cuenta nuevo reemplaza al que quedó a medio revisar.
 */
export async function descartarSinImportar(salvo: number | null) {
  const sobrantes = db
    .select({ id: estadosCuenta.id, archivo: estadosCuenta.archivo })
    .from(estadosCuenta)
    .where(
      and(
        isNull(estadosCuenta.importadoEn),
        salvo === null ? undefined : ne(estadosCuenta.id, salvo)
      )
    )
    .all();
  for (const fila of sobrantes) {
    db.delete(estadosCuenta).where(eq(estadosCuenta.id, fila.id)).run();
    await borrarPdfEstadoCuenta(fila.archivo);
  }
}

/**
 * Coteja los movimientos de un PDF recién leído. Si chocan con la bandeja
 * quedan en borrador para retomarlos sin volver a subir (ni a pagar con cuota
 * de IA) el PDF; si no, el borrador que hubiera se descarta: subir un estado
 * de cuenta nuevo reemplaza al anterior.
 */
async function cotejarYGuardarBorrador(
  movimientos: MovimientoEstadoCuenta[],
  conIA: boolean,
  estadoCuentaId: number
): Promise<AnalisisEstadoCuenta> {
  await descartarSinImportar(estadoCuentaId);
  const analisis = {
    ...(await cotejarMovimientos(movimientos, estadoCuentaId)),
    estadoCuentaId,
  };
  if (analisis.conflictosBandeja.length) {
    const valores = {
      creadoEn: new Date().toISOString(),
      movimientosJson: JSON.stringify(movimientos),
      conIA,
      estadoCuentaId,
    };
    db.insert(estadoCuentaBorrador)
      .values({ id: 1, ...valores })
      .onConflictDoUpdate({ target: estadoCuentaBorrador.id, set: valores })
      .run();
  } else {
    db.delete(estadoCuentaBorrador).run();
  }
  return analisis;
}

const DIRECTORIO = path.join(process.cwd(), "data", "estados-cuenta");

function ruta(archivo: string): string {
  return path.join(DIRECTORIO, path.basename(archivo));
}

/**
 * Guarda el PDF de un estado de cuenta. Sin `"use server"`: recibe un Buffer y
 * escribe en disco. En la base va sólo el nombre del archivo, y `basename`
 * impide que un valor alterado apunte fuera del directorio.
 * @returns el nombre del archivo, o null si el disco falló (el registro sigue
 * sirviendo, sin el PDF)
 */
async function guardarPdfEstadoCuenta(
  id: number,
  pdf: Buffer
): Promise<string | null> {
  try {
    await fs.mkdir(DIRECTORIO, { recursive: true });
    const archivo = `${id}.pdf`;
    await fs.writeFile(ruta(archivo), pdf);
    return archivo;
  } catch {
    return null;
  }
}

export async function leerPdfEstadoCuenta(archivo: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(ruta(archivo));
  } catch {
    return null;
  }
}

export async function borrarPdfEstadoCuenta(archivo: string | null) {
  if (!archivo) return;
  await fs.rm(ruta(archivo), { force: true }).catch(() => undefined);
}
