import { redondearCentavos } from "@/lib/formato";
import type { DatosQR } from "@/lib/cfe/qr";
import {
  esTimeout,
  monedaDesdeTexto,
  lineasDeTexto,
  parsearMontoFlexible,
  parsearMontoUY,
  parsearNombreItem,
  textoDePdf,
  type DetalleComprobante,
  type ItemComprobante,
  type Pedir,
} from "@/lib/cfe/comprobante";

/**
 * La cabecera sale del HTML del resultado y los ítems de un PDF aparte: un PDF
 * que no llega (o tarda de más) deja el comprobante sin ítems, no sin nada.
 */
export async function consultarUcfe(
  pedir: Pedir,
  urlBase: string,
  datos: DatosQR
): Promise<DetalleComprobante> {
  const urlConsulta = `${urlBase}?rut=${encodeURIComponent(datos.ruc)}`;

  const resFormulario = await pedir(urlConsulta);
  if (!resFormulario.ok) {
    throw new Error(`El procesador respondió ${resFormulario.status}`);
  }
  const cookie = resFormulario.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  const htmlFormulario = await resFormulario.text();

  const leerCampo = (id: string): string => {
    const match = htmlFormulario.match(new RegExp(`id="${id}" value="([^"]*)"`));
    if (!match) {
      throw new Error("No se pudo leer el formulario de uCFE");
    }
    return match[1];
  };

  const body = new URLSearchParams({
    __LASTFOCUS: "",
    __EVENTTARGET: "search",
    __EVENTARGUMENT: "",
    __VIEWSTATE: leerCampo("__VIEWSTATE"),
    __VIEWSTATEGENERATOR: leerCampo("__VIEWSTATEGENERATOR"),
    __EVENTVALIDATION: leerCampo("__EVENTVALIDATION"),
    rut: datos.ruc,
    type: datos.tipoCfe,
    serie: datos.serie,
    number: datos.numero,
    monto: String(Math.round(Number(datos.monto.replace(",", ".")))),
    codigoSeguridad: datos.hash.slice(0, 6),
  });

  const resBusqueda = await pedir(urlConsulta, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookie,
    },
    body: body.toString(),
    redirect: "follow",
  });
  if (!resBusqueda.ok) {
    throw new Error(`El procesador respondió ${resBusqueda.status}`);
  }
  const htmlResultado = await resBusqueda.text();

  if (/No se ha encontrado el CFE indicado/i.test(htmlResultado)) {
    throw new Error("Comprobante no encontrado en uCFE");
  }
  if (/El código de seguridad no corresponde/i.test(htmlResultado)) {
    throw new Error("El código de seguridad del comprobante no corresponde");
  }

  const { emisorNombre, total, moneda } = parsearResultadoUcfe(htmlResultado);

  const urlPdf = urlBase.replace(/[^/]*$/, "DescargarPDF.aspx");
  const sinItems = { emisorNombre, direccion: null, items: [], total, moneda };
  let bufferPdf: ArrayBuffer;
  try {
    const resPdf = await pedir(urlPdf, { headers: { Cookie: cookie } });
    if (!resPdf.ok || !(resPdf.headers.get("content-type") ?? "").includes("application/pdf")) {
      return sinItems;
    }
    bufferPdf = await resPdf.arrayBuffer();
  } catch (e) {
    if (esTimeout(e)) return sinItems;
    throw e;
  }

  const textoPdf = await textoDePdf(bufferPdf);
  const items = parsearItemsPdfUcfe(textoPdf);

  return {
    emisorNombre,
    direccion: null,
    items,
    total: total ?? totalPdfUcfe(textoPdf),
    moneda,
  };
}

/**
 * Lee la cabecera de la página de resultado de uCFE. Los ítems no están ahí:
 * vienen en el PDF.
 * @param html HTML de la página de resultado
 * @returns emisor, total (null si no se pudo leer) y moneda
 */
export function parsearResultadoUcfe(
  html: string
): Pick<DetalleComprobante, "emisorNombre" | "total" | "moneda"> {
  const emisorNombre =
    html.match(/<h3>([^<]+?)\s*-\s*RUT:/)?.[1]?.trim() ?? "Comercio desconocido";

  const totalCrudo = html.match(/Monto total a pagar:\s*([\d.,]+)/)?.[1];
  const total = totalCrudo ? parsearMontoFlexible(totalCrudo) : null;

  const monedaTexto = html.match(/Moneda:\s*([^<]+?)(?:<br|$)/)?.[1]?.trim();

  return { emisorNombre, total, moneda: monedaDesdeTexto(monedaTexto) };
}

const ENCABEZADO_ITEMS_UCFE =
  /Descripci[oó]n\s+Uni\s+\*\s+P\.?\s*Unitario\s*\$?\s+Desc\s+Rec\s+Cantidad\s+Importe\s*\$?/i;

const FILA_ITEM_UCFE =
  /^(?:(.+?)\s+)?(UN|U|KG|LT|L|GR|ML|CC)\s+(\d)\s+([\d.,]+)\s+[\d.,]+\s+[\d.,]+\s+(\d+(?:[.,]\d+)?)\s+([\d.,]+)$/i;

const TASA_IVA_POR_INDICADOR_UCFE: Record<string, number> = { "2": 10, "3": 22 };

export function parsearItemsPdfUcfe(texto: string): ItemComprobante[] {
  const lineas = lineasDeTexto(texto);

  const inicio = lineas.findIndex((l) => ENCABEZADO_ITEMS_UCFE.test(l));
  if (inicio === -1) return [];

  const items: ItemComprobante[] = [];
  const tasas: number[] = [];
  let nombreAcumulado: string[] = [];

  for (let i = inicio + 1; i < lineas.length; i++) {
    const linea = lineas[i];
    if (/^Medio de pago/i.test(linea)) break;

    const match = linea.match(FILA_ITEM_UCFE);
    if (!match) {
      nombreAcumulado.push(linea);
      continue;
    }

    const [, nombreEnFila, um, indicadorIva, precioUnitarioCrudo, cantidadCruda, importeCrudo] =
      match;
    const { nombre, tamano, unidades } = parsearNombreItem(
      [...nombreAcumulado, nombreEnFila].filter(Boolean).join(" ")
    );
    nombreAcumulado = [];
    tasas.push(TASA_IVA_POR_INDICADOR_UCFE[indicadorIva] ?? 0);

    const cantidad = Number(cantidadCruda.replace(",", "."));
    const esPeso = um.toUpperCase() === "KG" && Number.isFinite(cantidad) && cantidad > 0;

    items.push({
      nombre,
      tamano,
      unidades,
      precio: parsearMontoUY(importeCrudo),
      pesoTicket: esPeso ? cantidad : null,
      precioPorKiloTicket: esPeso ? parsearMontoUY(precioUnitarioCrudo) : null,
    });
  }

  const total = totalPdfUcfe(texto);
  const sumaLineas = items.reduce((acc, item) => acc + item.precio, 0);
  const lineasSinIva = total !== null && Math.abs(total - sumaLineas) > 0.05;
  if (!lineasSinIva) return items;

  return items.map((item, i) => ({
    ...item,
    precio: redondearCentavos(item.precio * (1 + tasas[i] / 100)),
  }));
}

/** El `TOTAL A PAGAR` impreso en el PDF de uCFE, o null si no se pudo leer. */
export function totalPdfUcfe(texto: string): number | null {
  const crudo = texto.match(/TOTAL A PAGAR:\s*([\d.,]+)/i)?.[1];
  const total = crudo ? parsearMontoUY(crudo) : NaN;
  return Number.isFinite(total) ? total : null;
}
