import { extractText, getDocumentProxy } from "unpdf";

export type ItemComprobante = {
  nombre: string;
  precio: number;
  pesoTicket: number | null;
  precioPorKiloTicket: number | null;
  tamano: string | null;
  unidades: number | null;
};

const FACTOR_A_UNIDAD_BASE: Record<string, { factor: number; base: string }> = {
  kg: { factor: 1, base: "kg" },
  kgs: { factor: 1, base: "kg" },
  g: { factor: 0.001, base: "kg" },
  gr: { factor: 0.001, base: "kg" },
  grs: { factor: 0.001, base: "kg" },
  l: { factor: 1, base: "L" },
  lt: { factor: 1, base: "L" },
  lts: { factor: 1, base: "L" },
  cc: { factor: 0.001, base: "L" },
  ml: { factor: 0.001, base: "L" },
};

function formatearCantidad(valor: number): string {
  return valor
    .toFixed(3)
    .replace(/0+$/, "")
    .replace(/\.$/, "");
}

export type NombreItemParseado = {
  nombre: string;
  tamano: string | null;
  unidades: number | null;
};

/**
 * Separa el peso/volumen o conteo que el POS pega al final del nombre de un ítem.
 * @param nombreCrudo nombre del ítem tal como viene del ticket
 * @returns nombre limpio, `tamano` (peso/volumen normalizado) y `unidades` (conteo), mutuamente excluyentes
 */
export function parsearNombreItem(nombreCrudo: string): NombreItemParseado {
  const nombre = nombreCrudo.replace(/\s+/g, " ").trim();

  const unidadesPatron = Object.keys(FACTOR_A_UNIDAD_BASE).join("|");
  const medida = nombre.match(
    new RegExp(
      `^(.*?)[\\sx*-]*((?<![a-zá-ú])[.,]\\d+|\\d+(?:[.,]\\d+)?)\\s*(${unidadesPatron})\\.?$`,
      "i"
    )
  );
  if (medida) {
    const base = medida[1].replace(/[\s.,x*-]+$/i, "").trim();
    const valor = Number(medida[2].replace(",", "."));
    const unidad = FACTOR_A_UNIDAD_BASE[medida[3].toLowerCase()];
    if (base && Number.isFinite(valor) && valor > 0) {
      return {
        nombre: base,
        tamano: `${formatearCantidad(valor * unidad.factor)}${unidad.base}`,
        unidades: null,
      };
    }
  }

  const conteo = nombre.match(
    /^(.*?)[\s.-]*(?:x\s*(\d{1,3})|(\d{1,3})\s*(?:un|uns|und|unid|unidad|unidades|u)\.?)$/i
  );
  if (conteo) {
    const base = conteo[1].replace(/[\s.,x*-]+$/i, "").trim();
    const cantidad = Number(conteo[2] ?? conteo[3]);
    if (base && Number.isFinite(cantidad) && cantidad > 0) {
      return { nombre: base, tamano: null, unidades: cantidad };
    }
  }

  return { nombre, tamano: null, unidades: null };
}

export type DetalleComprobante = {
  emisorNombre: string;
  direccion: string | null;
  items: ItemComprobante[];
  total: number | null;
  moneda: string | null;
};

/** Un `fetch` con timeout, que el orquestador le pasa a cada procesador. */
export type Pedir = (url: string, init?: RequestInit) => Promise<Response>;

export function esTimeout(e: unknown): boolean {
  return e instanceof Error && e.name === "TimeoutError";
}

/** El texto de un PDF de comprobante, una línea por renglón, todas las páginas. */
export async function textoDePdf(buffer: ArrayBuffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.join("\n");
}

/** Las líneas no vacías de un texto, sin espacios en los bordes. */
export function lineasDeTexto(texto: string): string[] {
  return texto
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

export function parsearMontoUY(texto: string): number {
  const limpio = texto.trim().replace(/\./g, "").replace(",", ".");
  return Number(limpio);
}

/**
 * Lee un monto sin saber qué convención de separadores usa: el último
 * separador seguido de 1 o 2 dígitos es el decimal, y el resto son miles.
 * Acepta `1285,00`, `1.285,00`, `1,285.00` y `1285.00`.
 * @returns null si el texto no es un monto
 */
export function parsearMontoFlexible(texto: string): number | null {
  const limpio = texto.trim();
  if (!/^\d[\d.,]*$/.test(limpio)) return null;

  const decimal = /[.,](\d{1,2})$/.exec(limpio);
  const entero = (decimal ? limpio.slice(0, decimal.index) : limpio).replace(
    /[.,]/g,
    ""
  );
  const monto = Number(decimal ? `${entero}.${decimal[1]}` : entero);
  return Number.isFinite(monto) ? monto : null;
}

/**
 * La moneda como código, a partir de cómo la escribe el comprobante
 * ("Peso uruguayo", "Dólar americano"). Una que no reconoce queda tal cual.
 */
export function monedaDesdeTexto(texto: string | undefined): string | null {
  if (!texto) return null;
  const normalizado = texto.toLowerCase();
  if (normalizado.includes("uruguay")) return "UYU";
  if (normalizado.includes("dólar") || normalizado.includes("dolar")) return "USD";
  return texto;
}
