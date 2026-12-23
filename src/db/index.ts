import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import * as schema from "./schema";

const dbPath =
  process.env.DATABASE_PATH ??
  path.join(process.cwd(), "data", "control-gastos.db");
mkdirSync(path.dirname(dbPath), { recursive: true });
const sqlite = new Database(dbPath);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

/**
 * `minusculas(texto)` para buscar sin distinguir mayúsculas. El `lower()` de
 * SQLite sólo conoce ASCII y deja una "É" como está; ésta es la de JS. Existe
 * sólo en esta conexión: Drizzle Studio o un `sqlite3` a mano no la tienen.
 */
sqlite.function("minusculas", { deterministic: true }, (texto: unknown) =>
  typeof texto === "string" ? texto.toLowerCase() : null
);

export const db = drizzle(sqlite, { schema });
