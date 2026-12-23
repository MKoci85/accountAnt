import "server-only";

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { escribirConfig, leerConfig } from "@/lib/config-server";
import { diasEntre } from "@/lib/fechas";
import { hoyISO } from "@/lib/formato";
import {
  ajustesDeRespaldo,
  CLAVES_RESPALDO,
  correspondeRespaldo,
  esFrecuenciaValida,
  type AjustesRespaldo,
  type RegistroRespaldo,
} from "@/lib/respaldo.mjs";

export type EstadoRespaldo = RegistroRespaldo & {
  ajustes: AjustesRespaldo;
  /** Si el próximo control del servicio (uno por hora) va a hacer uno. */
  pendiente: boolean;
  /** Días desde el último backup correcto; `null` si nunca hubo uno. */
  diasSinRespaldo: number | null;
};

const DIAS_DE_GRACIA = 2;
const DATOS = path.join(process.cwd(), "data");

async function leerAjustesRespaldo(): Promise<AjustesRespaldo> {
  const filas: Record<string, string | null> = {};
  for (const clave of Object.values(CLAVES_RESPALDO)) {
    filas[clave] = await leerConfig(clave);
  }
  return ajustesDeRespaldo(filas);
}

/**
 * Los ajustes del backup y lo que dejó anotado `scripts/respaldo.mjs` en su
 * última corrida. Un registro que falta o no se entiende cuenta como que nunca
 * hubo un backup.
 */
export async function obtenerEstadoRespaldo(): Promise<EstadoRespaldo> {
  let registro: Partial<RegistroRespaldo> = {};
  try {
    registro = JSON.parse(await readFile(path.join(DATOS, "ultimo-respaldo.json"), "utf8"));
  } catch {}

  const ajustes = await leerAjustesRespaldo();
  const ultimoCorrecto = registro.ultimoCorrecto ?? null;
  return {
    ajustes,
    ultimoCorrecto,
    destino: registro.destino ?? null,
    conClaves: registro.conClaves ?? null,
    ultimoIntento: registro.ultimoIntento ?? null,
    error: registro.error ?? null,
    pendiente: correspondeRespaldo(registro, ajustes, hoyISO()),
    diasSinRespaldo: ultimoCorrecto ? diasEntre(ultimoCorrecto, hoyISO()) : null,
  };
}

/** Si hay que avisar en el inicio: nunca hubo un backup, o el que tocaba no se hizo. */
export function respaldoAtrasado({ diasSinRespaldo, ajustes }: EstadoRespaldo): boolean {
  return diasSinRespaldo === null || diasSinRespaldo > ajustes.cadaDias + DIAS_DE_GRACIA;
}

async function prepararCarpeta(texto: string): Promise<string> {
  const limpio = texto.trim().replace(/^"(.*)"$/, "$1").trim();
  if (!limpio) throw new Error("La carpeta no puede estar vacía");
  if (!path.isAbsolute(limpio)) {
    throw new Error("Tiene que ser la ruta completa de la carpeta, con la unidad");
  }
  const carpeta = path.resolve(limpio);
  const desdeDatos = path.relative(DATOS, carpeta);
  if (!desdeDatos.startsWith("..") && !path.isAbsolute(desdeDatos)) {
    throw new Error("No puede estar dentro de la carpeta de datos de la app");
  }
  if (!existsSync(carpeta) && !existsSync(path.dirname(carpeta))) {
    throw new Error(`No existe la carpeta ${path.dirname(carpeta)}`);
  }
  try {
    if (!existsSync(carpeta)) await mkdir(carpeta);
    await rm(await mkdtemp(path.join(carpeta, ".respaldo-prueba-")), { recursive: true });
  } catch {
    throw new Error("La app no puede escribir en esa carpeta");
  }
  return carpeta;
}

/**
 * Guarda los ajustes que vengan en `cambio`. La carpeta se prueba antes: mejor
 * un error ahora que enterarse de que no se podía escribir días después.
 */
export async function escribirAjustesRespaldo(cambio: Partial<AjustesRespaldo>) {
  if (cambio.cadaDias !== undefined) {
    if (!esFrecuenciaValida(cambio.cadaDias)) throw new Error("Frecuencia desconocida");
    await escribirConfig(CLAVES_RESPALDO.cadaDias, String(cambio.cadaDias));
  }
  if (cambio.incluirClaves !== undefined) {
    await escribirConfig(CLAVES_RESPALDO.incluirClaves, cambio.incluirClaves === true ? "1" : "0");
  }
  if (cambio.carpeta !== undefined) {
    const carpeta = await prepararCarpeta(String(cambio.carpeta));
    await escribirConfig(CLAVES_RESPALDO.carpeta, carpeta);
  }
}
