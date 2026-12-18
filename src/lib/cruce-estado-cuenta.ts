import { cuotaCompatible } from "@/lib/estado-cuenta";
import { diasEntre } from "@/lib/fechas";

export const TOLERANCIA_MONTO = 2;

export const TOLERANCIA_DIAS = 1;

/** Una línea del estado de cuenta, con lo que hace falta para cruzarla. */
export type LineaACruzar = {
  indice: number;
  /** La fecha de la línea y, si es una cuota fechada al cierre, la de compra. */
  fechas: string[];
  montoPesos: number;
  /** El comercio al que va la línea, si ya se sabe cuál es. */
  emisorId: number | null;
  descripcion: string;
};

/** Un gasto cargado que puede ser una línea. */
export type GastoACruzar = {
  id: number;
  fecha: string;
  total: number;
  emisorId: number;
  /** El nombre del comercio y el texto de sus líneas. */
  textos: string[];
};

function distanciaEnDias(linea: LineaACruzar, gasto: GastoACruzar): number {
  return Math.min(...linea.fechas.map((f) => diasEntre(f, gasto.fecha)));
}

function mismoComercio(linea: LineaACruzar, gasto: GastoACruzar): boolean {
  return linea.emisorId !== null && linea.emisorId === gasto.emisorId;
}

/**
 * Reparte gastos entre líneas para que crucen la mayor cantidad posible, con
 * un gasto por línea a lo sumo. Cada línea prueba sus candidatos en orden; si
 * el que quiere ya lo tomó otra, ésa busca otro de los suyos para dejárselo.
 * @param candidatosDe los gastos posibles de cada línea, del preferido al último
 * @returns el gasto de cada línea que consiguió uno, por índice
 */
function repartir(
  indices: number[],
  candidatosDe: Map<number, number[]>
): Map<number, number> {
  const gastoDe = new Map<number, number>();
  const lineaDe = new Map<number, number>();
  const asignar = (indice: number, vistos: Set<number>): boolean => {
    for (const gastoId of candidatosDe.get(indice) ?? []) {
      if (vistos.has(gastoId)) continue;
      vistos.add(gastoId);
      const ocupante = lineaDe.get(gastoId);
      if (ocupante === undefined || asignar(ocupante, vistos)) {
        lineaDe.set(gastoId, indice);
        gastoDe.set(indice, gastoId);
        return true;
      }
    }
    return false;
  };
  for (const indice of indices) asignar(indice, new Set());
  return gastoDe;
}

/**
 * Qué gasto ya cargado es cada línea: misma fecha (±1 día) y mismo importe
 * (±$2). Se reparte por pasadas, de la coincidencia más segura a la menos:
 * fecha exacta y mismo comercio, fecha exacta, ±1 día y mismo comercio, ±1
 * día. Así una línea no le gana el gasto a otra que coincidía mejor sólo por
 * venir antes en el PDF, que es como una compra quedaba sin cruzar y se
 * importaba duplicada. Lo que cruza en una pasada ya no se toca en las
 * siguientes. Dentro de una pasada cada línea prefiere el importe más cercano,
 * pero si tomarlo deja sin gasto a otra que sólo podía ser ése, se queda con
 * otro de los suyos: se cruzan tantas líneas como se pueda.
 * @param usados gastos ya tomados; se le agregan los que se cruzan
 * @returns el gasto de cada línea cruzada, por índice
 */
export function cruzarExactos(
  lineas: LineaACruzar[],
  candidatos: GastoACruzar[],
  usados: Set<number>
): Map<number, number> {
  const cruzadas = new Map<number, number>();
  const pasadas: { dias: number; comercio: boolean }[] = [
    { dias: 0, comercio: true },
    { dias: 0, comercio: false },
    { dias: TOLERANCIA_DIAS, comercio: true },
    { dias: TOLERANCIA_DIAS, comercio: false },
  ];
  for (const pasada of pasadas) {
    const pendientes = lineas.filter((l) => !cruzadas.has(l.indice));
    const candidatosDe = new Map(
      pendientes.map((linea) => [
        linea.indice,
        candidatos
          .filter(
            (g) =>
              !usados.has(g.id) &&
              Math.abs(g.total - linea.montoPesos) <= TOLERANCIA_MONTO &&
              distanciaEnDias(linea, g) <= pasada.dias &&
              (!pasada.comercio || mismoComercio(linea, g)) &&
              cuotaCompatible(linea.descripcion, g.textos)
          )
          .sort(
            (a, b) =>
              Math.abs(a.total - linea.montoPesos) - Math.abs(b.total - linea.montoPesos) ||
              a.id - b.id
          )
          .map((g) => g.id),
      ])
    );
    const reparto = repartir(
      pendientes.map((l) => l.indice),
      candidatosDe
    );
    for (const linea of pendientes) {
      const gastoId = reparto.get(linea.indice);
      if (gastoId === undefined) continue;
      usados.add(gastoId);
      cruzadas.set(linea.indice, gastoId);
    }
  }
  return cruzadas;
}

/**
 * Qué diferencia de importe (como proporción) se acepta para que un gasto
 * que no coincide del todo pueda ser la misma compra, o null si a esa
 * distancia en días no puede serlo. Del mismo comercio, hasta 3 días y un
 * 15%: la propina que el ticket no trae, una línea mal leída, la fecha de
 * débito. De un comercio que todavía no se sabe cuál es, un 10% el mismo día
 * (la propina) y un 3% al día siguiente. De otro comercio conocido, sólo lo
 * que mueve una cotización: 3%, ±1 día. Más que eso propone compras de otro
 * comercio con montos parecidos, que en un día de varias compras chicas sobran.
 */
function diferenciaAceptada(
  mismo: boolean,
  conocido: boolean,
  dias: number
): number | null {
  if (mismo) return dias <= 3 ? 0.15 : null;
  if (dias > TOLERANCIA_DIAS) return null;
  if (!conocido && dias === 0) return 0.1;
  return 0.03;
}

/**
 * El gasto cargado que más se parece a una línea que no cruzó con ninguno.
 * No se decide solo: la línea se muestra como posible duplicado y el usuario
 * dice si es ese gasto o una compra aparte. Prefiere el mismo comercio, después
 * la menor diferencia de importe, después la fecha más cercana.
 * @param usados gastos ya tomados por otra línea; no se proponen
 */
export function gastoParecido(
  linea: LineaACruzar,
  candidatos: GastoACruzar[],
  usados: Set<number>
): GastoACruzar | null {
  const conocido = linea.emisorId !== null;
  const posibles = candidatos.flatMap((g) => {
    if (usados.has(g.id) || !cuotaCompatible(linea.descripcion, g.textos)) return [];
    const mismo = mismoComercio(linea, g);
    const dias = distanciaEnDias(linea, g);
    const aceptada = diferenciaAceptada(mismo, conocido, dias);
    const diferencia = Math.abs(g.total - linea.montoPesos) / linea.montoPesos;
    if (aceptada === null || diferencia > aceptada) return [];
    return [{ gasto: g, mismo, dias, diferencia }];
  });
  posibles.sort(
    (a, b) =>
      Number(b.mismo) - Number(a.mismo) ||
      a.diferencia - b.diferencia ||
      a.dias - b.dias ||
      a.gasto.id - b.gasto.id
  );
  return posibles[0]?.gasto ?? null;
}
