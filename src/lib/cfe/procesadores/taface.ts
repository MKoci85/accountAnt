import { redondearCentavos } from "@/lib/formato";
import type { DatosQR } from "@/lib/cfe/qr";
import {
  parsearMontoUY,
  parsearNombreItem,
  type DetalleComprobante,
  type ItemComprobante,
  type Pedir,
} from "@/lib/cfe/comprobante";

export async function consultarTaface(
  pedir: Pedir,
  urlBase: string,
  datos: DatosQR
): Promise<DetalleComprobante> {
  const partes = [
    datos.ruc,
    datos.tipoCfe,
    datos.numero,
    datos.serie,
    datos.monto,
    datos.hash.slice(0, 6),
  ];
  const url = `${urlBase}?${partes.map(encodeURIComponent).join(",")}`;

  const res = await pedir(url, { method: "GET" });
  if (!res.ok) {
    throw new Error(`El procesador respondió ${res.status}`);
  }

  return parsearComprobanteTaface(await res.text());
}

/**
 * Parsea el HTML de respuesta devuelto por TA-Face.
 * @param html HTML de respuesta del procesador
 * @returns detalle del comprobante
 */
export function parsearComprobanteTaface(html: string): DetalleComprobante {
  const gridMatch = html.match(/name="Grid1ContainerDataV" value='([^']*)'/);
  let filas: string[][] = [];
  if (gridMatch) {
    try {
      filas = JSON.parse(
        gridMatch[1].replace(/&#39;/g, "'").replace(/&amp;/g, "&")
      );
    } catch {
      filas = [];
    }
  }

  if (filas.length === 0) {
    throw new Error("Comprobante no encontrado en TA-Face");
  }

  const emisorNombre = campoTaface(html, "span_vEMIRZNSOC") ?? "Comercio desconocido";
  const direccion = campoTaface(html, "span_vEMIDOMFISCAL");
  const totalTexto = campoTaface(html, "span_vTOTMNTTOTAL");
  const total = totalTexto ? parsearMontoUY(totalTexto) : null;
  const moneda = campoTaface(html, "span_vTOTTPOMONEDA");

  const lineas = filas
    .filter((fila) => fila.length >= 9)
    .map((fila) => {
      const [, ivaPctCrudo, articuloCrudo, , cantidadCruda, um, precioUnitarioCrudo, , montoCrudo] =
        fila;
      const cantidad = Number(cantidadCruda.replace(",", "."));
      return {
        ...parsearNombreItem(articuloCrudo.replace(/^\s*\d+\s*-\s*/, "")),
        conIva: conIvaDeLinea(ivaPctCrudo),
        monto: parsearMontoUY(montoCrudo),
        precioUnitario: parsearMontoUY(precioUnitarioCrudo),
        cantidad,
        esPeso:
          um.trim().toUpperCase() === "KG" &&
          Number.isFinite(cantidad) &&
          cantidad > 0,
      };
    });

  const sumarIva = lineasSinIvaTaface(
    lineas.map((l) => ({ monto: l.monto, conIva: l.conIva(l.monto) })),
    total
  );
  const importe = (l: (typeof lineas)[number], valor: number) =>
    sumarIva ? l.conIva(valor) : valor;

  const items: ItemComprobante[] = lineas
    .map((l) => ({
      nombre: l.nombre,
      tamano: l.tamano,
      unidades: l.unidades,
      precio: importe(l, l.monto),
      pesoTicket: l.esPeso ? l.cantidad : null,
      precioPorKiloTicket: l.esPeso ? importe(l, l.precioUnitario) : null,
    }))
    .filter((item) => item.precio > 0);

  return { emisorNombre, direccion, items, total, moneda };
}

/**
 * Decide si los importes de línea de un comprobante de TA-Face vienen sin IVA.
 * Depende del comercio: hay emisores que mandan cada línea neta y otros que la
 * mandan con IVA incluido, y el HTML no lo dice. Se elige la lectura cuya suma
 * queda más cerca del total del comprobante; sin total, se asume sin IVA.
 * @param lineas importe de cada línea tal como vino y con su IVA sumado
 * @param total total del comprobante, o null si no se pudo leer
 * @returns true si hay que sumarle el IVA a cada línea
 */
export function lineasSinIvaTaface(
  lineas: { monto: number; conIva: number }[],
  total: number | null
): boolean {
  if (total === null || !Number.isFinite(total)) return true;
  const sumaTalCual = lineas.reduce((acc, l) => acc + l.monto, 0);
  const sumaConIva = lineas.reduce((acc, l) => acc + l.conIva, 0);
  return Math.abs(total - sumaConIva) < Math.abs(total - sumaTalCual);
}

function conIvaDeLinea(ivaPctCrudo: string): (montoNeto: number) => number {
  const ivaPct = Number(ivaPctCrudo.replace(",", ".").replace("%", ""));
  if (!Number.isFinite(ivaPct) || ivaPct <= 0) return (montoNeto) => montoNeto;
  return (montoNeto) => redondearCentavos(montoNeto * (1 + ivaPct / 100));
}

function campoTaface(html: string, id: string): string | null {
  const match = html.match(new RegExp(`id="${id}"[^>]*>([^<]*)<`));
  const texto = match?.[1]?.trim();
  return texto ? texto : null;
}
