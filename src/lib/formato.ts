import { diaDeLaSemana, sumarDias } from "@/lib/fechas";

const MESES_CORTOS = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic",
];

/**
 * Redondea un importe a centavos. Los totales se acumulan multiplicando
 * (cantidad × precio, y un precio por kilo ya es una división), así que sin esto
 * aparecen restos como `225.01694000000001`. Es el único lugar donde se redondea
 * plata: con `toFixed`, un negativo (un descuento) redondea igual que su
 * positivo, cosa que `Math.round` no hace.
 */
export function redondearCentavos(monto: number): number {
  return Number(monto.toFixed(2));
}

/**
 * Si un importe se puede guardar como el de una compra: un número finito,
 * mayor que cero y con dos decimales a lo sumo. Un negativo es un descuento,
 * que no se importa como gasto, y un tercer decimal es un error de tipeo.
 */
export function esImporteValido(monto: unknown): monto is number {
  return (
    typeof monto === "number" &&
    Number.isFinite(monto) &&
    monto > 0 &&
    redondearCentavos(monto) === monto
  );
}

export function formatearMonto(monto: number, opciones?: { decimales?: number }) {
  const redondeado = redondearCentavos(monto);
  const decimales = opciones?.decimales;
  const numero =
    decimales === undefined
      ? redondeado.toLocaleString("es-UY", { maximumFractionDigits: 2 })
      : redondeado.toLocaleString("es-UY", {
          minimumFractionDigits: decimales,
          maximumFractionDigits: decimales,
        });
  return `$ ${numero}`;
}

/**
 * Inverso de `formatearMonto`, para texto tipeado por el usuario.
 * @param texto texto a interpretar (formato es-UY: miles con punto, decimales con coma)
 * @returns el número, o null si no se puede interpretar
 */
export function parsearMonto(texto: string): number | null {
  const limpio = texto.trim().replace(/[$\s\u00a0]/g, "");
  if (!limpio) return null;

  let normalizado: string;
  if (limpio.includes(",")) {
    normalizado = limpio.replace(/\./g, "").replace(",", ".");
  } else {
    const partes = limpio.split(".");
    normalizado =
      partes.length > 2 || (partes.length === 2 && partes[1].length === 3)
        ? partes.join("")
        : limpio;
  }

  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : null;
}

function desdeISO(fechaISO: string) {
  const [anio, mes, dia] = fechaISO.split("-").map(Number);
  return new Date(anio, mes - 1, dia);
}

/**
 * Si el texto es una fecha `aaaa-mm-dd` que existe en el calendario. El
 * formato solo no alcanza: `2026-02-31` lo cumple, y guardada así ordena y
 * filtra como una fecha que nunca ocurrió.
 */
export function esFechaISOValida(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [anio, mes, dia] = texto.split("-").map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    fecha.getUTCFullYear() === anio &&
    fecha.getUTCMonth() === mes - 1 &&
    fecha.getUTCDate() === dia
  );
}

export function formatearFechaCorta(fechaISO: string) {
  const [, mes, dia] = fechaISO.split("-");
  return `${dia} ${MESES_CORTOS[Number(mes) - 1]}`;
}

export function formatearFechaLarga(fecha: string | Date) {
  const d = typeof fecha === "string" ? desdeISO(fecha) : fecha;
  return d.toLocaleDateString("es-UY", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function nombreMes(fecha: Date = new Date()) {
  return fecha.toLocaleDateString("es-UY", { month: "long" });
}

export function aISO(fecha: Date) {
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

/**
 * `dd/mm hh:mm` en 24 h, armado a mano. `Intl` no sirve para algo que se
 * dibuja en el servidor y se hidrata en el navegador: Node separa "p. m." con
 * un espacio no separable y Chrome con uno común, y React tira el error de
 * hidratación.
 */
export function formatearDiaHora(fecha: Date) {
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${dos(fecha.getDate())}/${dos(fecha.getMonth() + 1)} ${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`;
}

export function hoyISO() {
  return aISO(new Date());
}

/**
 * @returns el período del primer día del mes hasta hoy, en fechas ISO.
 */
export function mesEnCurso(hoy: Date = new Date()) {
  return {
    desde: aISO(new Date(hoy.getFullYear(), hoy.getMonth(), 1)),
    hasta: aISO(hoy),
  };
}

const DIAS_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/**
 * El encabezado de un día en una lista de gastos: "Hoy · martes 9", "Ayer ·
 * lunes 8" o "domingo 7 dic". Recibe `hoy` en vez de leer el reloj, así el
 * servidor y el navegador dibujan lo mismo.
 */
export function etiquetaDia(fechaISO: string, hoy: string) {
  const dia = Number(fechaISO.slice(8, 10));
  const nombre = DIAS_SEMANA[diaDeLaSemana(fechaISO)];
  if (fechaISO === hoy) return `Hoy · ${nombre} ${dia}`;
  if (fechaISO === sumarDias(hoy, -1)) return `Ayer · ${nombre} ${dia}`;
  return `${nombre} ${formatearFechaCorta(fechaISO).replace(/^0/, "")}`;
}
