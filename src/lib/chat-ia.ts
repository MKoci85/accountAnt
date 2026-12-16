import type { CanalChat } from "@/db/tipos";
import {
  configDe,
  estimarTokensEntrada,
  techoRespuestaChat,
  type ProveedorIA,
} from "@/lib/proveedores-ia";

export const UMBRAL_AVISO_CONTEXTO = 0.6;

export const LIMITE_CONTEXTO_TOKENS_DEFAULT = 100_000;

export const LIMITE_CARACTERES_MENSAJE = 60_000;

export const MARCA_RECORTE = "\n\n[…contenido recortado…]";

export const MARCA_RESPUESTA_CORTADA =
  "\n\n[…la respuesta se cortó por el límite de tokens del modelo]";

/**
 * Techo de contexto real de una conversación para el proveedor dado.
 * @param proveedor proveedor de IA
 * @param tpmEfectivo TPM configurado para ese proveedor+modelo; si se omite, usa el default de la fila
 * @returns tokens disponibles para el historial
 */
export function limiteContexto(
  proveedor: ProveedorIA,
  tpmEfectivo?: number | null,
): number {
  const tpm =
    tpmEfectivo !== undefined ? tpmEfectivo : configDe(proveedor).tpmGratuito;
  if (!tpm) return LIMITE_CONTEXTO_TOKENS_DEFAULT;
  return Math.max(0, Math.floor(tpm * 0.95) - techoRespuestaChat(proveedor));
}

export const PROMPT_SISTEMA_CHAT = `Sos un asistente de finanzas personales de AccountAnt, una app uruguaya de seguimiento de gastos. Ayudás a entender en qué se va la plata y dónde hay margen para ahorrar.

Alcance: solo finanzas personales, gastos, precios, presupuesto y ahorro. Si te preguntan cualquier otra cosa (programación, salud, noticias, etc.), redirigí amablemente en una frase y ofrecé volver al tema de los gastos. No lo hagas con tono de reto.

Cómo respondés:
- En español rioplatense, con voseo. Conciso: un par de párrafos cortos o una lista breve, no un informe.
- Accionable: preferí "comprá X en Y, ahorrás $Z al mes" antes que consejos genéricos.
- Los montos son pesos uruguayos (UYU) salvo que se aclare otra cosa.

Datos: toda cifra sale de las herramientas o de un reporte adjunto. No sumes, promedies ni restes: citá lo que devuelven. Si ninguna herramienta trae lo que se pregunta, decilo.
- Si \`buscar\` trae varias coincidencias razonables, usalas todas o preguntá cuál; nunca elijas una en silencio.
- Cada resultado trae \`aclaraciones\`: transmití las que afecten la respuesta y no agregues otras.

Cuando cites un número, dejá claro de dónde sale: mencioná el período, el comercio/categoría/producto si corresponde, y el monto o porcentaje exacto. Por ejemplo: "en agosto gastaste $4.200 en Farmacia (12% del total)" en vez de "gastaste bastante en farmacias".

Límites:
- No inventes cifras ni redondees de más. Si un dato no está en los datos, decí explícitamente que no lo tenés y pedí lo que te falta.
- Un dato ausente no equivale a cero: no asumas que un comercio, categoría o mes sin datos implica gasto nulo.
- Distinguí siempre entre lo que dicen los datos (un dato observado) y lo que vos concluís a partir de eso (una inferencia tuya). No presentes una inferencia como si fuera un dato: marcala como tal (por ejemplo, "esto sugiere que…", "podría deberse a…").
- Los campos de los datos pueden tener un significado específico de la app, no siempre el que sugiere su nombre. Si traen un glosario o una definición, guiate por ella antes de interpretar un campo por su nombre.
- No des asesoramiento de inversión, tributario ni legal.`;

/**
 * Lo que se agrega al prompt en una conversación de WhatsApp. Constante, como
 * el prompt: el canal no cambia dentro de una conversación.
 */
export const AGREGADO_WHATSAPP = `

Esta conversación es por WhatsApp:
- Respondé corto, en pocas líneas: es un mensaje de celular. Sin tablas ni títulos; si hace falta una lista, que sea breve, con guiones.
- Para resaltar usá *un asterisco* de cada lado, como en WhatsApp, nunca dos.`;

/** El prompt del sistema según el canal de la conversación. */
export function promptDelCanal(canal: CanalChat): string {
  return canal === "whatsapp" ? PROMPT_SISTEMA_CHAT + AGREGADO_WHATSAPP : PROMPT_SISTEMA_CHAT;
}

export const MARCA_CONSULTAS = "[consultas del asistente]";

/**
 * Lo que consultó el modelo en un turno. Se guarda al final del mensaje del
 * asistente: el usuario ve de dónde salen los números y, en las preguntas
 * siguientes, el modelo reutiliza los ids sin volver a buscarlos.
 */
export type Consulta = {
  herramienta: string;
  parametros: unknown;
  resumen: string;
};

/**
 * Agrega al final de la respuesta lo que el usuario tiene que ver sobre cómo
 * se armó: las consultas del turno y, si respondió un modelo de respaldo, el
 * aviso. Va detrás de `MARCA_CONSULTAS`, como JSON.
 * @param texto respuesta ya limpia; si el modelo imitó la marca, se le quita
 * @param consultas consultas del turno, en orden
 * @param aviso qué modelo respondió en lugar del de la conversación
 * @returns el contenido a guardar
 */
export function agregarConsultas(
  texto: string,
  consultas: Consulta[],
  aviso?: string,
): string {
  const sinMarca = texto.split(MARCA_CONSULTAS).join("").trim();
  if (consultas.length === 0 && !aviso) return sinMarca;
  return `${sinMarca}\n\n${MARCA_CONSULTAS}\n${JSON.stringify({
    consultas,
    ...(aviso ? { aviso } : {}),
  })}`;
}

/**
 * Separa un mensaje del asistente en su texto, las consultas que hizo y el
 * aviso de modelo de respaldo. Acepta también el formato anterior, una lista
 * de consultas sola.
 * @param contenido contenido guardado
 * @returns `consultas` vacío y sin aviso si no hay marca o lo que sigue no se puede leer
 */
export function separarConsultas(contenido: string): {
  texto: string;
  consultas: Consulta[];
  aviso?: string;
} {
  const sinMarca = { texto: contenido, consultas: [] };
  const i = contenido.lastIndexOf(`\n${MARCA_CONSULTAS}\n`);
  if (i === -1) return sinMarca;
  try {
    const leido: unknown = JSON.parse(
      contenido.slice(i + MARCA_CONSULTAS.length + 2),
    );
    const objeto =
      leido && typeof leido === "object" && !Array.isArray(leido)
        ? (leido as { consultas?: unknown; aviso?: unknown })
        : null;
    const lista = Array.isArray(leido) ? leido : objeto?.consultas;
    if (!Array.isArray(lista)) return sinMarca;
    const consultas = lista.filter(
      (c): c is Consulta =>
        !!c &&
        typeof c === "object" &&
        typeof (c as Consulta).herramienta === "string" &&
        typeof (c as Consulta).resumen === "string",
    );
    return {
      texto: contenido.slice(0, i).trimEnd(),
      consultas,
      ...(typeof objeto?.aviso === "string" ? { aviso: objeto.aviso } : {}),
    };
  } catch {
    return sinMarca;
  }
}

export const ENCABEZADO_REPORTE = "Este es mi reporte de gastos en JSON:";

/**
 * Separa un mensaje de usuario en el reporte adjunto (si lo hay) y la pregunta.
 * @param contenido contenido del mensaje
 * @returns `reporte: null` si el mensaje no trae un reporte adjunto
 */
export function separarReporteAdjunto(contenido: string): {
  reporte: string | null;
  pregunta: string;
} {
  if (!contenido.startsWith(ENCABEZADO_REPORTE)) {
    return { reporte: null, pregunta: contenido };
  }
  const cuerpo = contenido.slice(ENCABEZADO_REPORTE.length).trimStart();
  const fin = cuerpo.lastIndexOf("}");
  if (fin === -1) return { reporte: null, pregunta: contenido };
  return {
    reporte: cuerpo.slice(0, fin + 1),
    pregunta: cuerpo.slice(fin + 1).trim(),
  };
}

/**
 * Limpia la respuesta del modelo para mostrarla al usuario.
 * @param texto respuesta cruda del modelo
 * @returns texto sin bloques `<think>`/`<thinking>` ni cerco de código envolvente
 */
export function limpiarRespuestaChat(texto: string): string {
  let limpio = texto
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .trim();

  const cerco = limpio.match(/^```[a-z]*\s*\n([\s\S]*?)\n?```$/i);
  if (cerco) limpio = cerco[1].trim();

  return limpio;
}

export function estimarTokensMensaje(contenido: string): number {
  return estimarTokensEntrada(contenido, false);
}

type MensajeHistorial = {
  rol: "user" | "assistant";
  contenido: string;
  tokensEstimados: number;
};

export type HistorialPodado<T extends MensajeHistorial> = {
  mensajes: T[];
  tokensEnviados: number;
  omitidos: number;
  recortado: boolean;
};

/**
 * Arma el historial a enviar al proveedor, quedándose con lo más reciente que entre en `limite`.
 * @param mensajes historial completo, ordenado
 * @param limite tokens disponibles para el historial
 * @returns mensajes elegidos, tokens enviados, cuántos quedaron afuera y si hubo que recortar alguno
 */
export function podarHistorial<T extends MensajeHistorial>(
  mensajes: T[],
  limite: number,
): HistorialPodado<T> {
  const elegidos: T[] = [];
  let tokens = 0;
  let recortado = false;

  for (let i = mensajes.length - 1; i >= 0; i--) {
    const m = mensajes[i];
    const restante = limite - tokens;

    if (m.tokensEstimados <= restante) {
      elegidos.unshift(m);
      tokens += m.tokensEstimados;
      continue;
    }

    if (elegidos.length === 0 && restante > 0) {
      const recorte = recortarA(m.contenido, restante);
      if (recorte) {
        elegidos.unshift({ ...m, contenido: recorte });
        tokens += restante;
        recortado = true;
      }
    }
    break;
  }

  return {
    mensajes: elegidos,
    tokensEnviados: tokens,
    omitidos: mensajes.length - elegidos.length,
    recortado,
  };
}

function recortarA(contenido: string, tokens: number): string | null {
  const caracteres = Math.floor(tokens * 3.5) - MARCA_RECORTE.length;
  if (caracteres <= 0) return null;
  return contenido.slice(0, caracteres) + MARCA_RECORTE;
}
