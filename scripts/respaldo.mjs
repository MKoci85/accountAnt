import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  ajustesDeRespaldo,
  correspondeRespaldo,
  esClaveSecreta,
  respaldosABorrar,
} from "../src/lib/respaldo.mjs";

/**
 * Hace el backup del día: la base, las fotos de la bandeja y los PDF de los
 * estados de cuenta, en `<carpeta>/AAAA-MM-DD/`. La carpeta, cada cuántos días y
 * si lleva las claves se eligen en Ajustes. Con `--si-corresponde` (así lo llama
 * el servicio) no hace nada si todavía no toca.
 *
 * La copia de la base se arma en `data/` y recién va al destino cuando ya
 * está terminada: si no lleva las claves, nunca pasaron por ahí. En el destino se
 * escribe con otro nombre y se renombra al final: un backup cortado nunca queda
 * con nombre de backup.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATOS = join(RAIZ, "data");
const BASE = process.env.DATABASE_PATH ?? join(DATOS, "control-gastos.db");
const ESTADO = join(DATOS, "ultimo-respaldo.json");
const NOMBRE_BASE = "control-gastos.db";
const PREFIJO_TEMPORAL = ".respaldo-";
const CARPETAS = ["entrantes", "estados-cuenta"];

function ahora() {
  const d = new Date();
  const dos = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}` +
    `T${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`
  );
}

async function leerEstado() {
  try {
    return JSON.parse(await readFile(ESTADO, "utf8"));
  } catch {
    return {};
  }
}

async function guardarEstado(estado) {
  const temporal = `${ESTADO}.tmp`;
  await writeFile(temporal, JSON.stringify(estado, null, 2));
  await renombrar(temporal, ESTADO);
}

async function borrarTemporales(carpeta) {
  for (const entrada of await readdir(carpeta, { withFileTypes: true })) {
    if (entrada.isDirectory() && entrada.name.startsWith(PREFIJO_TEMPORAL)) {
      await rm(join(carpeta, entrada.name), { recursive: true, force: true });
    }
  }
}

async function renombrar(desde, hasta) {
  for (let intento = 1; ; intento++) {
    try {
      return await rename(desde, hasta);
    } catch (e) {
      if (intento === 5 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      await esperar(intento * 500);
    }
  }
}

function leerAjustes() {
  const base = new Database(BASE, { readonly: true, fileMustExist: true });
  try {
    const filas = base.prepare("SELECT clave, valor FROM configuracion").all();
    return ajustesDeRespaldo(Object.fromEntries(filas.map((f) => [f.clave, f.valor])));
  } finally {
    base.close();
  }
}

async function copiarBase(archivo, incluirClaves) {
  const origen = new Database(BASE, { readonly: true, fileMustExist: true });
  try {
    await origen.backup(archivo);
  } finally {
    origen.close();
  }

  const copia = new Database(archivo);
  try {
    copia.pragma("journal_mode = DELETE");
    if (!incluirClaves) {
      const borrar = copia.prepare("DELETE FROM configuracion WHERE clave = ?");
      for (const { clave } of copia.prepare("SELECT clave FROM configuracion").all()) {
        if (esClaveSecreta(clave)) borrar.run(clave);
      }
      copia.exec("VACUUM");
    }
  } finally {
    copia.close();
  }
}

function verificarBase(archivo) {
  const base = new Database(archivo, { readonly: true, fileMustExist: true });
  try {
    const resultado = base.pragma("integrity_check", { simple: true });
    if (resultado !== "ok") throw new Error(`La copia de la base está dañada: ${resultado}`);
  } finally {
    base.close();
  }
}

async function respaldar(dia, { carpeta: destino, incluirClaves }) {
  if (!existsSync(destino)) {
    if (!existsSync(dirname(destino))) {
      throw new Error(`No existe la carpeta de destino: ${destino}`);
    }
    await mkdir(destino);
  }
  await borrarTemporales(DATOS);
  await borrarTemporales(destino);

  const local = await mkdtemp(join(DATOS, PREFIJO_TEMPORAL));
  const parcial = await mkdtemp(join(destino, PREFIJO_TEMPORAL));
  try {
    await copiarBase(join(local, NOMBRE_BASE), incluirClaves);
    await cp(join(local, NOMBRE_BASE), join(parcial, NOMBRE_BASE));
    verificarBase(join(parcial, NOMBRE_BASE));
    for (const carpeta of CARPETAS) {
      const origen = join(DATOS, carpeta);
      if (existsSync(origen)) await cp(origen, join(parcial, carpeta), { recursive: true });
    }

    const final = join(destino, dia);
    if (existsSync(final)) {
      const anterior = join(destino, `${PREFIJO_TEMPORAL}anterior-${dia}`);
      await renombrar(final, anterior);
      try {
        await renombrar(parcial, final);
      } catch (e) {
        await renombrar(anterior, final);
        throw e;
      }
      await rm(anterior, { recursive: true, force: true });
    } else {
      await renombrar(parcial, final);
    }
  } finally {
    await rm(local, { recursive: true, force: true });
    await rm(parcial, { recursive: true, force: true });
  }
}

async function rotar(dia, destino) {
  const carpetas = (await readdir(destino, { withFileTypes: true }))
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  for (const nombre of respaldosABorrar(carpetas, dia)) {
    await rm(join(destino, nombre), { recursive: true, force: true });
  }
}

const inicio = ahora();
const hoy = inicio.slice(0, 10);
const registro = await leerEstado();
let error = null;

try {
  const ajustes = leerAjustes();
  if (process.argv.includes("--si-corresponde") && !correspondeRespaldo(registro, ajustes, hoy)) {
    process.exit(0);
  }
  await respaldar(hoy, ajustes);
  registro.ultimoCorrecto = inicio;
  registro.destino = ajustes.carpeta;
  registro.conClaves = ajustes.incluirClaves;
  console.log(`Backup: listo en ${join(ajustes.carpeta, hoy)}`);
  try {
    await rotar(hoy, ajustes.carpeta);
  } catch (e) {
    throw new Error(`El backup se hizo, pero no se pudieron borrar los viejos: ${e.message}`);
  }
} catch (e) {
  error = e.message;
  console.error(`Backup: ${error}`);
  process.exitCode = 1;
}
await guardarEstado({ ...registro, ultimoIntento: inicio, error });
