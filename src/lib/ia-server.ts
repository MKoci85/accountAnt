import "server-only";

import { esFechaISOValida } from "@/lib/formato";
import {
  leerApiKeyIA,
  leerModeloIA,
  leerModelosRespaldo,
  leerProveedorIA,
  leerTpmEfectivo,
} from "@/lib/config-server";
import {
  llamar,
  type ImagenAdjunta,
} from "@/lib/ia-cliente";
import {
  estadoCuota,
  mensajeEspera,
  registrarUso,
} from "@/lib/limitador-ia";
import {
  cadenaDeModelos,
  configDe,
  convieneOtroModelo,
  esProveedorValido,
  estimarTokensEntrada,
  presupuestoRespuesta,
  type ProveedorIA,
} from "@/lib/proveedores-ia";
import { redactarDatosPersonales } from "@/lib/pdf";
import {
  esNoConsumo,
  type MovimientoEstadoCuenta,
} from "@/lib/estado-cuenta";
import type { OrigenUsoIA } from "@/db/tipos";

export type FuenteIA =
  | { tipo: "texto"; texto: string }
  | { tipo: "imagen"; base64: string; mimeType: string };

const PROMPT_EXTRACCION = `Extraé los movimientos de consumo de este estado de cuenta de tarjeta uruguayo.
Devolvé SOLO un array JSON, sin texto alrededor, con objetos:
{"fecha":"YYYY-MM-DD","descripcion":"...","monto":1234.56,"moneda":"UYU"|"USD"}

Reglas:
- Incluí las compras y también los descuentos, bonificaciones y devoluciones (por ejemplo la reducción de IVA por pagar con tarjeta): esos van con el monto en NEGATIVO.
- Ignorá saldos, pagos de la tarjeta, seguros y totales.
- El año viene en 2 dígitos: asumí 20XX.
- No redondees los montos, respetá los decimales.
- Si no podés determinar la moneda, usá UYU.`;

const PROMPT_EXTRACCION_TICKET = `Extraé el detalle de este ticket o nota de pedido de un comercio uruguayo.
Devolvé SOLO un objeto JSON, sin texto alrededor, con esta forma:
{"comercio":"...","fecha":"YYYY-MM-DD","total":1234.56,"items":[{"nombre":"...","cantidad":1,"peso":null,"precioPorKilo":null,"precio":1234.56}]}

Reglas:
- Es UNA sola compra: todos los productos van en "items".
- "precio" es el importe TOTAL de esa línea, no el precio unitario.
- "cantidad" es cuántas unidades: si el ticket no la aclara, usá 1.
- "peso" es el peso en KILOS de una línea vendida por balanza (fiambre, quesos, verdura, carne, pan por peso). Convertilo a kilos: "320 g" es 0.32, "1/2 kg" es 0.5, "1,250" de balanza es 1.25. Si la línea no es por peso o el ticket no dice el peso, usá null.
- "precioPorKilo" es el precio por kilo cuando el ticket lo muestra, en general al lado del peso ("0,320 x 650"). Si no aparece, usá null.
- En una línea por peso, "cantidad" es 1: el peso va en "peso", nunca en "cantidad".
- Transcribí el nombre del producto tal como está escrito, sin corregirlo ni expandirlo.
- Ignorá subtotales, totales y descuentos en "items": solo los productos.
- "total" es el TOTAL a pagar tal como está escrito en el ticket o la nota. Copialo, NUNCA lo calcules sumando las líneas. Si no aparece escrito, usá null.
- Si el ticket no dice el comercio, usá "" (string vacío).
- Si el ticket no tiene fecha, usá "" (string vacío).
- El año puede venir en 2 dígitos: asumí 20XX.
- No redondees los importes, respetá los decimales.`;

const PROMPT_EXTRACCION_LINK = `En esta foto de un ticket uruguayo hay impreso un link de consulta de DGI, con esta forma:
https://www.efactura.dgi.gub.uy/consultaQR/cfe?RUC,tipo,serie,numero,monto,fecha,hash
Devolvé SOLO un objeto JSON, sin texto alrededor: {"link":"..."}

Reglas:
- El link suele ocupar varios renglones: unilos en uno solo, sin espacios.
- Transcribilo carácter por carácter, respetando mayúsculas y minúsculas. No corrijas ni completes nada.
- Conservá los escapes tal como están impresos (%2b, %2f, %3d).
- Si el ticket imprime aparte el RUC y el "Código de seguridad" (los primeros 6 caracteres del último campo), usalos para resolver caracteres dudosos, como 0 y O.
- Si la foto no tiene ese link, devolvé {"link":null}.`;

function extraerJSON(
  texto: string,
  delimitadores: readonly [string, string] = ["[", "]"],
): unknown {
  const sinRazonamiento = texto
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "");

  const fence = sinRazonamiento.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidatos = fence ? [fence[1]] : [];

  const [abre, cierra] = delimitadores;
  const inicio = sinRazonamiento.indexOf(abre);
  const fin = sinRazonamiento.lastIndexOf(cierra);
  if (inicio !== -1 && fin > inicio) {
    candidatos.push(sinRazonamiento.slice(inicio, fin + 1));
  }
  candidatos.push(sinRazonamiento);

  for (const c of candidatos) {
    try {
      return JSON.parse(c.trim());
    } catch {}
  }
  return undefined;
}

function mensajeSinJSON(texto: string): string {
  const limpio = texto.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!limpio) {
    return "El modelo devolvió una respuesta vacía. Puede que el modelo elegido no acepte imágenes: revisalo en Ajustes.";
  }
  const muestra = limpio.length > 150 ? `${limpio.slice(0, 150)}…` : limpio;
  return `El modelo no devolvió un JSON válido. Respondió: "${muestra}"`;
}

/**
 * Un negativo es un descuento, salvo que sea el pago de la tarjeta: el prompt
 * pide ignorarlo, pero si el modelo lo deja pasar se contaría como descuento.
 */
function validarMovimientos(crudo: unknown): MovimientoEstadoCuenta[] | null {
  if (!Array.isArray(crudo)) return null;

  const movimientos: MovimientoEstadoCuenta[] = [];
  for (const item of crudo) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;

    const fecha = typeof o.fecha === "string" ? o.fecha : "";
    if (!esFechaISOValida(fecha)) continue;

    const monto =
      typeof o.monto === "number"
        ? o.monto
        : Number(
            String(o.monto ?? "")
              .replace(/\./g, "")
              .replace(",", "."),
          );
    if (!Number.isFinite(monto) || monto === 0) continue;

    const descripcion = String(o.descripcion ?? "").trim();
    if (!descripcion) continue;
    if (monto < 0 && esNoConsumo(descripcion)) continue;

    movimientos.push({
      fecha,
      descripcion,
      monto,
      moneda: o.moneda === "USD" ? "USD" : "UYU",
    });
  }

  return movimientos.length ? movimientos : null;
}

async function extraerConIA(
  fuente: FuenteIA,
  prompt: string,
  origen: OrigenUsoIA,
  proveedorElegido?: ProveedorIA,
): Promise<
  | { ok: true; texto: string; aviso?: string }
  | { ok: false; error: string }
> {
  if (proveedorElegido !== undefined && !esProveedorValido(proveedorElegido)) {
    return { ok: false, error: "Proveedor de IA desconocido" };
  }
  const proveedor = proveedorElegido ?? (await leerProveedorIA());
  const apiKey = await leerApiKeyIA(proveedor);
  if (!apiKey) {
    return {
      ok: false,
      error: `No hay API key configurada para ${configDe(proveedor).nombre}`,
    };
  }
  const principal = await leerModeloIA(proveedor);
  const modelos = cadenaDeModelos(
    principal,
    await leerModelosRespaldo(proveedor),
  );

  let promptFinal = prompt;
  let imagen: ImagenAdjunta | undefined;

  if (fuente.tipo === "texto") {
    promptFinal = `${prompt}\n\nContenido:\n${redactarDatosPersonales(fuente.texto)}`;
  } else {
    imagen = { base64: fuente.base64, mimeType: fuente.mimeType };
  }

  const tokensEntrada = estimarTokensEntrada(
    proveedor,
    promptFinal,
    imagen !== undefined,
  );
  let errorPrincipal: string | null = null;
  const sinRespuesta: string[] = [];

  for (const modelo of modelos) {
    const tpm = await leerTpmEfectivo(proveedor, modelo);
    const maxTokens = presupuestoRespuesta(
      proveedor,
      tokensEntrada,
      undefined,
      tpm,
    );
    if (maxTokens === null) {
      if (errorPrincipal !== null) continue;
      const { nombre } = configDe(proveedor);
      return {
        ok: false,
        error: `La consulta no entra en la cuota por minuto de ${nombre} (${tpm} tokens). ${
          imagen
            ? "Las fotos cuestan un extra fijo en este proveedor: probá con otro desde el selector."
            : "Probá con un archivo más corto o cambiá de proveedor en el selector."
        }`,
      };
    }

    const cuota = await estadoCuota(
      proveedor,
      modelo,
      tokensEntrada + maxTokens,
    );
    if (cuota.esperaMs > 0) {
      if (errorPrincipal !== null) continue;
      return {
        ok: false,
        error: mensajeEspera(cuota, configDe(proveedor).nombre, modelo),
      };
    }

    await registrarUso(proveedor, modelo, tokensEntrada + maxTokens, origen);

    const r = await llamar(
      proveedor,
      apiKey,
      modelo,
      { mensajes: [{ rol: "user", contenido: promptFinal, imagen }] },
      maxTokens,
    );
    if (r.ok) {
      return {
        ok: true,
        texto: r.texto,
        aviso:
          modelo === principal
            ? undefined
            : `Respondió ${modelo} porque ${principal} no estaba disponible. Puede leer con menos precisión: revisá el resultado.`,
      };
    }

    errorPrincipal ??= r.error;
    if (!convieneOtroModelo(r.status)) {
      return { ok: false, error: modelo === principal ? r.error : errorPrincipal };
    }
    sinRespuesta.push(modelo);
  }

  const respaldos = sinRespuesta.filter((m) => m !== principal);
  return {
    ok: false,
    error:
      respaldos.length > 0
        ? `${errorPrincipal} Tampoco respondieron los modelos de respaldo (${respaldos.join(", ")}).`
        : (errorPrincipal ?? "El proveedor no respondió"),
  };
}

/**
 * Interpreta un estado de cuenta (texto o imagen) con IA.
 * @param fuente Texto o imagen del estado de cuenta.
 * @param proveedorElegido Proveedor a usar solo para este análisis; sin esto, el activo.
 * @returns Los movimientos extraídos, o el error si la IA no pudo interpretarlo.
 */
export async function interpretarEstadoCuentaConIA(
  fuente: FuenteIA,
  proveedorElegido?: ProveedorIA,
): Promise<{
  ok: boolean;
  movimientos?: MovimientoEstadoCuenta[];
  error?: string;
  aviso?: string;
}> {
  const r = await extraerConIA(
    fuente,
    PROMPT_EXTRACCION,
    "estado-cuenta",
    proveedorElegido,
  );
  if (!r.ok) return { ok: false, error: r.error };

  const crudo = extraerJSON(r.texto);
  if (crudo === undefined) {
    return { ok: false, error: mensajeSinJSON(r.texto) };
  }

  const movimientos = validarMovimientos(crudo);
  if (!movimientos) {
    return { ok: false, error: "El modelo no encontró movimientos legibles" };
  }

  return { ok: true, movimientos, aviso: r.aviso };
}

export type TicketCrudo = {
  comercio: string;
  fecha: string;
  /**
   * El total impreso, si el modelo lo encontró. No valida nada por sí solo:
   * es contra qué cotejar la suma de las líneas, igual que el monto del QR.
   */
  total: number | null;
  items: {
    nombre: string;
    cantidad: number;
    peso: number | null;
    precioPorKilo: number | null;
    precio: number;
  }[];
};

function pesoOpcional(valor: unknown): number | null {
  if (typeof valor === "number") {
    return Number.isFinite(valor) && valor > 0 ? valor : null;
  }
  const texto = String(valor ?? "")
    .trim()
    .replace(/\s+/g, "");
  if (!texto) return null;

  const fraccion = texto.match(/^(\d+)\/(\d+)$/);
  if (fraccion) {
    const dividido = Number(fraccion[1]) / Number(fraccion[2]);
    return Number.isFinite(dividido) && dividido > 0 ? dividido : null;
  }

  const numero = Number(texto.replace(",", "."));
  return Number.isFinite(numero) && numero > 0 ? numero : null;
}

function importeOpcional(valor: unknown): number | null {
  if (typeof valor === "number") {
    return Number.isFinite(valor) && valor > 0 ? valor : null;
  }
  const texto = String(valor ?? "").trim();
  if (!texto) return null;

  const numero = Number(texto.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(numero) && numero > 0 ? numero : null;
}

function validarTicket(crudo: unknown): TicketCrudo | null {
  if (!crudo || typeof crudo !== "object" || Array.isArray(crudo)) return null;
  const o = crudo as Record<string, unknown>;

  if (!Array.isArray(o.items)) return null;

  const items: TicketCrudo["items"] = [];
  for (const item of o.items) {
    if (!item || typeof item !== "object") continue;
    const i = item as Record<string, unknown>;

    const nombre = String(i.nombre ?? "").trim();
    if (!nombre) continue;

    const precio =
      typeof i.precio === "number"
        ? i.precio
        : Number(
            String(i.precio ?? "")
              .replace(/\./g, "")
              .replace(",", "."),
          );
    if (!Number.isFinite(precio) || precio <= 0) continue;

    const cantidadCruda =
      typeof i.cantidad === "number"
        ? i.cantidad
        : Number(String(i.cantidad ?? "").replace(",", "."));
    const cantidad =
      Number.isFinite(cantidadCruda) && cantidadCruda > 0 ? cantidadCruda : 1;

    items.push({
      nombre,
      cantidad,
      peso: pesoOpcional(i.peso),
      precioPorKilo: importeOpcional(i.precioPorKilo),
      precio,
    });
  }

  if (!items.length) return null;

  const fecha = typeof o.fecha === "string" ? o.fecha : "";
  return {
    comercio: String(o.comercio ?? "").trim(),
    fecha: esFechaISOValida(fecha) ? fecha : "",
    total: importeOpcional(o.total),
    items,
  };
}

/**
 * Interpreta una foto de ticket o nota de pedido con IA: una compra con N ítems.
 * @param fuente Imagen del ticket.
 * @param proveedorElegido Proveedor a usar solo para este análisis; sin esto, el activo.
 * @returns El ticket extraído, o el error si la IA no pudo interpretarlo.
 */
export async function interpretarTicketConIA(
  fuente: FuenteIA,
  proveedorElegido?: ProveedorIA,
): Promise<{ ok: boolean; ticket?: TicketCrudo; error?: string; aviso?: string }> {
  const r = await extraerConIA(
    fuente,
    PROMPT_EXTRACCION_TICKET,
    "ticket",
    proveedorElegido,
  );
  if (!r.ok) return { ok: false, error: r.error };

  const crudo = extraerJSON(r.texto, ["{", "}"]);
  if (crudo === undefined) {
    return { ok: false, error: mensajeSinJSON(r.texto) };
  }

  const ticket = validarTicket(crudo);
  if (!ticket) {
    return { ok: false, error: "El modelo no encontró ítems legibles en el ticket" };
  }

  return { ok: true, ticket, aviso: r.aviso };
}

/**
 * Lee con IA el link de consulta de DGI impreso en un ticket que no trae QR.
 * @param fuente Imagen del ticket.
 * @param proveedorElegido Proveedor a usar solo para esta lectura; sin esto, el activo.
 * @returns El link tal como lo transcribió el modelo, o el error si no lo encontró.
 */
export async function interpretarLinkCfeConIA(
  fuente: FuenteIA,
  proveedorElegido?: ProveedorIA,
): Promise<{ ok: boolean; link?: string; error?: string; aviso?: string }> {
  const r = await extraerConIA(
    fuente,
    PROMPT_EXTRACCION_LINK,
    "ticket",
    proveedorElegido,
  );
  if (!r.ok) return { ok: false, error: r.error };

  const crudo = extraerJSON(r.texto, ["{", "}"]);
  if (crudo === undefined) {
    return { ok: false, error: mensajeSinJSON(r.texto) };
  }

  const link =
    crudo && typeof crudo === "object"
      ? (crudo as Record<string, unknown>).link
      : null;
  if (typeof link !== "string" || !link.trim()) {
    return {
      ok: false,
      error: "La IA no encontró un link de consulta de DGI en la foto",
    };
  }

  return { ok: true, link: link.trim(), aviso: r.aviso };
}
