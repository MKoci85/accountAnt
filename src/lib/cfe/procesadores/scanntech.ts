import type { DatosQR } from "@/lib/cfe/qr";
import {
  parsearMontoUY,
  parsearNombreItem,
  type DetalleComprobante,
  type ItemComprobante,
  type Pedir,
} from "@/lib/cfe/comprobante";

export async function consultarScanntech(
  pedir: Pedir,
  urlBase: string,
  datos: DatosQR
): Promise<DetalleComprobante> {
  const body = new URLSearchParams({
    rut: datos.ruc,
    tipoCfe: datos.tipoCfe,
    serie: datos.serie,
    nroCFE: datos.numero,
    monto: datos.monto,
    fecha: datos.fecha,
    hash: datos.hash.slice(0, 6),
  });

  const res = await pedir(urlBase, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    redirect: "follow",
  });

  if (!res.ok) {
    throw new Error(`El procesador respondió ${res.status}`);
  }

  const buffer = await res.arrayBuffer();
  const html = new TextDecoder("iso-8859-1").decode(buffer);

  return parsearComprobanteScanntech(html);
}

/**
 * Parsea el HTML de boleta devuelto por Scanntech.
 * @param html HTML de respuesta del procesador
 * @returns detalle del comprobante
 */
export function parsearComprobanteScanntech(html: string): DetalleComprobante {
  const filas = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
    [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((td) =>
      textoDeCelda(td[1])
    )
  );

  const emisorNombre =
    filas.find((f) => f.length === 1 && f[0] && !/\d/.test(f[0]))?.[0] ??
    "Comercio desconocido";

  const direccionFila = filas.find(
    (f) => f.length === 1 && /^[A-ZÁÉÍÓÚÑ0-9 .,]+$/.test(f[0] ?? "") && /\d/.test(f[0] ?? "") && !/^RUT:/i.test(f[0] ?? "")
  );
  const direccion = direccionFila?.[0] ?? null;

  const items: ItemComprobante[] = [];
  let total: number | null = null;

  for (const fila of filas) {
    if (fila.length === 0) continue;
    const ultima = fila[fila.length - 1];

    if (/^TOTAL:/i.test(fila[0] ?? "")) {
      const monto = ultima.replace(/[^\d.,]/g, "");
      if (monto) total = parsearMontoUY(monto);
      continue;
    }

    if (fila.length === 1) {
      const detalle = parsearFilaDetalle(fila[0] ?? "");
      const ultimoItem = items[items.length - 1];
      if (detalle && ultimoItem) {
        if (detalle.esPeso) {
          ultimoItem.pesoTicket = detalle.cantidad;
          ultimoItem.precioPorKiloTicket = detalle.precioUnitario;
        } else {
          ultimoItem.unidades = detalle.cantidad;
        }
      }
      continue;
    }

    if (fila.length === 2 && ES_MONTO.test(ultima)) {
      const crudo = fila[0];
      if (crudo) {
        const { nombre, tamano, unidades } = parsearNombreItem(crudo);
        items.push({
          nombre,
          tamano,
          unidades,
          precio: parsearMontoUY(ultima),
          pesoTicket: null,
          precioPorKiloTicket: null,
        });
      }
    }
  }

  return { emisorNombre, direccion, items, total, moneda: null };
}

const ES_MONTO = /^\d{1,3}(\.\d{3})*,\d{2}$/;

const FILA_DETALLE = /^\(\s*(\d+(?:[.,]\d+)?)\s*[xX]\s*(\d{1,3}(?:\.\d{3})*(?:,\d+)?)\s*\)$/;

function parsearFilaDetalle(
  celda: string
): { cantidad: number; precioUnitario: number; esPeso: boolean } | null {
  const match = celda.trim().match(FILA_DETALLE);
  if (!match) return null;
  const crudo = match[1];
  const cantidad = Number(crudo.replace(",", "."));
  const precioUnitario = parsearMontoUY(match[2]);
  if (!Number.isFinite(cantidad) || cantidad <= 0) return null;
  if (!Number.isFinite(precioUnitario) || precioUnitario <= 0) return null;
  return { cantidad, precioUnitario, esPeso: /[.,]/.test(crudo) };
}

function textoDeCelda(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
