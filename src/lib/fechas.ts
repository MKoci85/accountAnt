/**
 * Aritmética sobre fechas ISO (`YYYY-MM-DD`). Cada fecha se trata como el
 * mediodía UTC de ese día: así ningún huso horario ni cambio de hora la corre
 * al día anterior o al siguiente. Lo que depende del día *local* del usuario
 * (`hoyISO`, `mesEnCurso`) está en `lib/formato.ts`.
 */

const MS_POR_DIA = 86_400_000;

function mediodiaUTC(fechaISO: string): Date {
  return new Date(`${fechaISO.slice(0, 10)}T12:00:00Z`);
}

const dosDigitos = (n: number) => String(n).padStart(2, "0");

/** Días entre dos fechas, sin signo. */
export function diasEntre(a: string, b: string): number {
  return Math.abs(Math.round((mediodiaUTC(a).getTime() - mediodiaUTC(b).getTime()) / MS_POR_DIA));
}

/** @param dias negativo para restar. */
export function sumarDias(fechaISO: string, dias: number): string {
  const d = mediodiaUTC(fechaISO);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Suma meses de calendario. Si el día no existe en el mes de llegada se queda
 * en el último día de ese mes (30/06 − 4 meses = 28/02), en vez de desbordar
 * al mes siguiente como hace `Date#setMonth`.
 * @param meses negativo para restar.
 */
export function sumarMeses(fechaISO: string, meses: number): string {
  const [anio, mes, dia] = fechaISO.slice(0, 10).split("-").map(Number);
  const indice = anio * 12 + (mes - 1) + meses;
  const anioNuevo = Math.floor(indice / 12);
  const mesNuevo = indice - anioNuevo * 12;
  const ultimoDia = new Date(Date.UTC(anioNuevo, mesNuevo + 1, 0)).getUTCDate();
  return `${anioNuevo}-${dosDigitos(mesNuevo + 1)}-${dosDigitos(Math.min(dia, ultimoDia))}`;
}

/** @returns 0 = domingo … 6 = sábado. */
export function diaDeLaSemana(fechaISO: string): number {
  return mediodiaUTC(fechaISO).getUTCDay();
}
