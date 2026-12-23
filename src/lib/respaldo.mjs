const DIARIOS = 14;
const MESES = 12;
const MS_POR_DIA = 86_400_000;

export const CLAVES_RESPALDO = /** @type {const} */ ({
  carpeta: "respaldo_carpeta",
  cadaDias: "respaldo_cada_dias",
  incluirClaves: "respaldo_incluir_claves",
});

/** Cada cuántos días se puede hacer. No hay menos de uno: es una carpeta por día. */
export const FRECUENCIAS_RESPALDO = [
  { dias: 1, etiqueta: "Todos los días" },
  { dias: 2, etiqueta: "Cada 2 días" },
  { dias: 3, etiqueta: "Cada 3 días" },
  { dias: 7, etiqueta: "Una vez por semana" },
  { dias: 15, etiqueta: "Cada 15 días" },
  { dias: 30, etiqueta: "Una vez por mes" },
];

/**
 * @typedef {{ carpeta: string, cadaDias: number, incluirClaves: boolean }} AjustesRespaldo
 *
 * Lo que deja anotado cada corrida. `destino` y `conClaves` son los del último
 * backup correcto, no los del último intento.
 * @typedef {{
 *   ultimoCorrecto: string | null,
 *   destino: string | null,
 *   conClaves: boolean | null,
 *   ultimoIntento: string | null,
 *   error: string | null,
 * }} RegistroRespaldo
 */

/** @type {AjustesRespaldo} */
export const RESPALDO_POR_DEFECTO = {
  carpeta: "F:\\iCloud Drive\\iCloudDrive\\AccountAnt",
  cadaDias: 1,
  incluirClaves: false,
};

/** @param {unknown} dias */
export function esFrecuenciaValida(dias) {
  return FRECUENCIAS_RESPALDO.some((f) => f.dias === dias);
}

/**
 * Los ajustes a partir de las filas de `configuracion`; lo que falta o no es
 * válido queda en su valor por defecto.
 * @param {Record<string, string | null | undefined>} filas por clave.
 * @returns {AjustesRespaldo}
 */
export function ajustesDeRespaldo(filas) {
  const cadaDias = Number(filas[CLAVES_RESPALDO.cadaDias]);
  return {
    carpeta: filas[CLAVES_RESPALDO.carpeta]?.trim() || RESPALDO_POR_DEFECTO.carpeta,
    cadaDias: esFrecuenciaValida(cadaDias) ? cadaDias : RESPALDO_POR_DEFECTO.cadaDias,
    incluirClaves: filas[CLAVES_RESPALDO.incluirClaves] === "1",
  };
}

/**
 * Si toca hacer un backup: nunca hubo uno, ya pasaron los días elegidos, o el
 * último se hizo con otra carpeta u otra decisión sobre las claves.
 * @param {Partial<RegistroRespaldo>} registro
 * @param {AjustesRespaldo} ajustes
 * @param {string} hoy `AAAA-MM-DD`.
 * @returns {boolean}
 */
export function correspondeRespaldo(registro, ajustes, hoy) {
  if (!registro.ultimoCorrecto) return true;
  if (registro.destino !== ajustes.carpeta) return true;
  if (registro.conClaves !== ajustes.incluirClaves) return true;
  const ultimo = registro.ultimoCorrecto.slice(0, 10);
  const dias = Math.round((Date.parse(hoy) - Date.parse(ultimo)) / MS_POR_DIA);
  return !(dias >= 0 && dias < ajustes.cadaDias);
}

/**
 * Si un nombre de carpeta es el de un backup: una fecha `AAAA-MM-DD` que existe.
 * @param {string} nombre
 * @returns {boolean}
 */
export function esCarpetaDeRespaldo(nombre) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nombre)) return false;
  const fecha = new Date(`${nombre}T12:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === nombre;
}

/**
 * Qué backups borrar después de hacer uno nuevo. Quedan los 14 más recientes y
 * el primero de cada uno de los últimos 12 meses, contando el actual. Se
 * cuentan backups y no días de calendario: si la máquina estuvo apagada un mes,
 * los anteriores no se pierden al volver. Nunca devuelve algo que no sea una
 * carpeta de backup, ni una con fecha futura.
 * @param {string[]} nombres lo que hay en la carpeta de destino.
 * @param {string} hoy `AAAA-MM-DD`.
 * @returns {string[]}
 */
export function respaldosABorrar(nombres, hoy) {
  const fechas = nombres.filter((n) => esCarpetaDeRespaldo(n) && n <= hoy).sort();
  const conservar = new Set(fechas.slice(-DIARIOS));

  const [anio, mes] = hoy.split("-").map(Number);
  const mesActual = anio * 12 + mes;
  const mesesVistos = new Set();
  for (const fecha of fechas) {
    const [a, m] = fecha.split("-").map(Number);
    const indice = a * 12 + m;
    if (mesActual - indice >= MESES || mesesVistos.has(indice)) continue;
    mesesVistos.add(indice);
    conservar.add(fecha);
  }

  return fechas.filter((f) => !conservar.has(f));
}

/**
 * Si una clave de la tabla `configuracion` guarda un secreto (API keys, tokens y
 * clave secreta de WhatsApp). Salvo que se elija incluirlas en Ajustes, esas
 * filas se sacan de la copia: el destino suele estar sincronizado con la nube.
 * @param {string} clave
 * @returns {boolean}
 */
export function esClaveSecreta(clave) {
  return /api_?key|token|secret|password/i.test(clave);
}
