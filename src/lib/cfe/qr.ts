import { esFechaISOValida } from "@/lib/formato";
import type { DetalleComprobante } from "@/lib/cfe/comprobante";

export type DatosQR = {
  ruc: string;
  tipoCfe: string;
  serie: string;
  numero: string;
  monto: string;
  fecha: string;
  hash: string;
};

/**
 * Parsea el texto de un QR de CFE uruguayo.
 * @param textoQR contenido crudo leído del QR
 * @returns los campos del CFE
 */
export function parsearQR(textoQR: string): DatosQR {
  const texto = textoQR.replace(/\s+/g, "");
  const comaIndex = texto.indexOf("?");
  const datos = comaIndex >= 0 ? texto.slice(comaIndex + 1) : texto;

  const campos = decodeURIComponent(datos).split(",");
  if (campos.length !== 7) {
    throw new Error("El código QR no tiene el formato esperado de un CFE uruguayo");
  }

  const [ruc, tipoCfe, serie, numero, monto, fecha, hash] = campos.map((c) =>
    c.trim()
  );
  if (!ruc || !tipoCfe || !serie || !numero || !monto || !fecha || !hash) {
    throw new Error("El código QR no tiene el formato esperado de un CFE uruguayo");
  }

  return { ruc, tipoCfe, serie, numero, monto, fecha, hash };
}

const LINK_CFE = /(?:https?:\/\/)?[\w.-]*dgi\.gub\.uy\/consultaQR[^\s?]*\?\S*/i;

/**
 * El link de consulta de DGI que trae un texto, aunque venga con algo escrito
 * alrededor. Es lo que da la cámara del celular al leer el QR, y lleva los
 * mismos datos que éste. Si el primer tramo no alcanza se prueba con todo lo
 * que sigue: un link copiado del papel puede venir cortado en renglones.
 * @returns el link, o null si el texto no trae ninguno. Uno incompleto se
 *   devuelve igual: `parsearQR` es quien lo rechaza.
 */
export function linkCfeEnTexto(texto: string): string | null {
  const encontrado = LINK_CFE.exec(texto);
  if (!encontrado) return null;
  const tramo = encontrado[0];
  const resto = texto.slice(encontrado.index).replace(/\s+/g, "");
  return !esLinkCompleto(tramo) && esLinkCompleto(resto) ? resto : tramo;
}

function esLinkCompleto(link: string): boolean {
  try {
    parsearQR(link);
    return true;
  } catch {
    return false;
  }
}

/**
 * La fecha del QR en formato ISO (`aaaa-mm-dd`). Casi todos los emisores la
 * escriben `dd/mm/aaaa`, pero no es lo único que circula: hay POS que mandan
 * `aaaammdd` (Tata) o directamente la ISO.
 * @returns null si no es ninguna de las tres o no es una fecha posible.
 */
export function fechaISODesdeQR(fechaQR: string): string | null {
  const latina = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(fechaQR);
  const iso = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(fechaQR);
  const [a, mes, d] = latina
    ? [latina[3], latina[2], latina[1]]
    : iso
      ? [iso[1], iso[2], iso[3]]
      : [];
  if (!a || !mes || !d) return null;
  const fecha = `${a}-${mes.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return esFechaISOValida(fecha) ? fecha : null;
}

/**
 * El monto del QR como número. Es el total del comprobante en su propia
 * moneda, que el QR no dice cuál es.
 */
export function montoDesdeQR(montoQR: string): number | null {
  const monto = Number(montoQR);
  return Number.isFinite(monto) && monto > 0 ? monto : null;
}

/**
 * Si el detalle que contestó un proveedor probado a ciegas (sin estar mapeado
 * al emisor) es de este comprobante. No todos dicen "no existe" igual:
 * Scanntech contesta una página sin filas, y uCFE trae el total sin ítems si
 * le falla el PDF. Con total legible tiene que coincidir con el monto del QR
 * (±$1, los dos en la moneda del comprobante); sin ítems ni total no hay nada
 * que diga que es éste, y asignarle ese proveedor al emisor sería inventarlo.
 * @param detalle respuesta del proveedor, antes de convertir de moneda
 * @param datos campos del QR
 */
export function detalleCorrespondeAlQR(
  detalle: DetalleComprobante,
  datos: DatosQR
): boolean {
  const montoQR = montoDesdeQR(datos.monto);
  const total =
    detalle.total !== null && Number.isFinite(detalle.total) ? detalle.total : null;
  if (total !== null && montoQR !== null && Math.abs(total - montoQR) > 1) {
    return false;
  }
  if (detalle.items.length > 0) return true;
  return total !== null && montoQR !== null;
}
