import type { DatosQR } from "@/lib/cfe/qr";
import {
  monedaDesdeTexto,
  lineasDeTexto,
  parsearMontoUY,
  parsearNombreItem,
  textoDePdf,
  type DetalleComprobante,
  type ItemComprobante,
  type Pedir,
} from "@/lib/cfe/comprobante";

export async function consultarFacturalista(
  pedir: Pedir,
  urlBase: string,
  datos: DatosQR
): Promise<DetalleComprobante> {
  const body = new URLSearchParams({
    action: "ConsultaCFE",
    tipo: datos.tipoCfe,
    serie: datos.serie,
    numero: datos.numero,
    monto: datos.monto,
    codigo: datos.hash.slice(0, 6),
    rut: datos.ruc,
  });

  const res = await pedir(urlBase.split("?")[0], {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    redirect: "follow",
  });
  if (!res.ok) {
    throw new Error(`El procesador respondió ${res.status}`);
  }

  if (!(res.headers.get("content-type") ?? "").includes("application/pdf")) {
    throw new Error("Comprobante no encontrado en FacturaLista");
  }

  return parsearComprobantePdfFacturalista(await textoDePdf(await res.arrayBuffer()));
}

const ENCABEZADO_ITEMS_FACTURALISTA =
  /^CANT\s+NOMBRE\s+DESCRIPCI[OÓ]N\s+PU\s+DESC\s+IMPORTE$/i;

const FILA_ITEM_FACTURALISTA =
  /^(\d+(?:[.,]\d+)?)\s+(.+?)\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)$/;

/**
 * Parsea el texto del PDF que FacturaLista devuelve como respuesta a la consulta.
 * @param texto texto extraído del PDF con `unpdf`
 * @returns detalle del comprobante
 */
export function parsearComprobantePdfFacturalista(
  texto: string
): DetalleComprobante {
  const lineas = lineasDeTexto(texto);

  const inicioItems = lineas.findIndex((l) =>
    ENCABEZADO_ITEMS_FACTURALISTA.test(l)
  );
  if (inicioItems === -1) {
    throw new Error("El PDF de FacturaLista no tiene el formato esperado");
  }

  const finDatos = lineas.findIndex((l) => /^RUT EMISOR/i.test(l));
  const emisorNombre = lineas[0] ?? "Comercio desconocido";
  const direccion =
    finDatos > 1 ? lineas.slice(1, finDatos).join(", ") : null;

  const indiceMoneda = lineas.findIndex((l) =>
    /^FECHA DE DOCUMENTO\s+MONEDA$/i.test(l)
  );
  const moneda = monedaDesdeTexto(
    indiceMoneda === -1
      ? undefined
      : lineas[indiceMoneda + 1]?.replace(/^\S+\s+/, "")
  );

  const totalCrudo = lineas
    .find((l) => /Total a pagar\s+[\d.,]+/i.test(l))
    ?.match(/Total a pagar\s+([\d.,]+)/i)?.[1];
  const total = totalCrudo ? parsearMontoUY(totalCrudo) : null;

  const items: ItemComprobante[] = [];
  for (let i = inicioItems + 1; i < lineas.length; i++) {
    const linea = lineas[i];
    if (/^(Exp\.Servicios|Subtotal|Total)/i.test(linea)) break;

    const match = linea.match(FILA_ITEM_FACTURALISTA);
    if (!match) continue;

    const [, , textoCrudo, , , importeCrudo] = match;
    const { nombre, tamano, unidades } = parsearNombreItem(
      sinDescripcionRepetida(textoCrudo)
    );

    items.push({
      nombre,
      tamano,
      unidades,
      precio: parsearMontoUY(importeCrudo),
      pesoTicket: null,
      precioPorKiloTicket: null,
    });
  }

  if (items.length === 0) {
    throw new Error("Comprobante no encontrado en FacturaLista");
  }

  return { emisorNombre, direccion, items, total, moneda };
}

function sinDescripcionRepetida(texto: string): string {
  const palabras = texto.split(/\s+/);
  if (palabras.length % 2 !== 0) return texto;

  const mitad = palabras.length / 2;
  const nombre = palabras.slice(0, mitad).join(" ");
  return nombre === palabras.slice(mitad).join(" ") ? nombre : texto;
}
