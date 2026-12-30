import { createHmac, timingSafeEqual } from "node:crypto";
import { linkCfeEnTexto } from "@/lib/cfe/qr";

export const MODOS_RESPUESTA = ["nunca", "problemas", "siempre"] as const;
export type ModoRespuesta = (typeof MODOS_RESPUESTA)[number];

/**
 * Comprueba la firma con la que Meta acompaña cada webhook
 * (`X-Hub-Signature-256: sha256=<hmac del cuerpo con el secreto de la app>`).
 * El webhook es lo único de la app abierto a internet: sin esto, cualquiera
 * que conozca la URL podría hacerse pasar por Meta.
 * @param cuerpo El cuerpo tal como llegó, sin re-serializar: la firma es sobre esos bytes.
 */
export function firmaValida(
  cuerpo: string,
  cabecera: string | null,
  secreto: string
): boolean {
  if (!cabecera?.startsWith("sha256=") || !secreto) return false;
  const esperada = createHmac("sha256", secreto).update(cuerpo).digest();
  const recibida = Buffer.from(cabecera.slice("sha256=".length), "hex");
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

/** Deja sólo los dígitos: "+598 99 123 456" y "59899123456" son el mismo número. */
export function normalizarNumero(numero: string): string {
  return numero.replace(/\D/g, "");
}

/**
 * Lista de números separados por coma, punto y coma o salto de línea. El
 * espacio no separa: "+598 99 123 456" es un solo número.
 */
export function parsearNumeros(texto: string): string[] {
  return Array.from(
    new Set(texto.split(/[,;\n]+/).map(normalizarNumero).filter(Boolean))
  );
}

export type MensajeEntrante = {
  id: string;
  remitente: string;
  /** Id del archivo en Meta cuando el mensaje es una imagen; null si es otra cosa. */
  mediaId: string | null;
  /** El texto de un mensaje de texto, que va al asistente. Una foto no lo lleva aunque tenga epígrafe. */
  texto?: string;
  /** El link de DGI de un comprobante, si el texto trae uno. Se lee como un QR y no va al asistente. */
  linkCfe?: string;
};

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null;
}

/**
 * Saca los mensajes entrantes de un webhook de WhatsApp. Sólo los dirigidos al
 * número configurado: el mismo webhook recibe también avisos de estado
 * (entregado, leído), que no traen `messages` y se ignoran solos. Una foto
 * mandada "como documento" cuenta como imagen.
 */
export function mensajesDeWebhook(
  payload: unknown,
  phoneNumberId: string
): MensajeEntrante[] {
  if (!esObjeto(payload) || !Array.isArray(payload.entry)) return [];

  const mensajes: MensajeEntrante[] = [];
  for (const entrada of payload.entry) {
    if (!esObjeto(entrada) || !Array.isArray(entrada.changes)) continue;
    for (const cambio of entrada.changes) {
      const valor = esObjeto(cambio) ? cambio.value : null;
      if (!esObjeto(valor) || !Array.isArray(valor.messages)) continue;
      const destino = esObjeto(valor.metadata) ? valor.metadata.phone_number_id : null;
      if (destino !== phoneNumberId) continue;

      for (const m of valor.messages) {
        if (!esObjeto(m) || typeof m.id !== "string" || typeof m.from !== "string") {
          continue;
        }
        let mediaId: string | null = null;
        if (esObjeto(m.image) && typeof m.image.id === "string") {
          mediaId = m.image.id;
        } else if (
          esObjeto(m.document) &&
          typeof m.document.id === "string" &&
          typeof m.document.mime_type === "string" &&
          m.document.mime_type.startsWith("image/")
        ) {
          mediaId = m.document.id;
        }
        const texto =
          !mediaId && esObjeto(m.text) && typeof m.text.body === "string"
            ? m.text.body.trim()
            : "";
        const linkCfe = linkCfeEnTexto(texto);
        mensajes.push({
          id: m.id,
          remitente: normalizarNumero(m.from),
          mediaId,
          ...(linkCfe ? { linkCfe } : texto ? { texto } : {}),
        });
      }
    }
  }
  return mensajes;
}

/** Lo que pasó con un mensaje, en los términos que le importan a la respuesta. */
export type DesenlaceMensaje =
  | {
      tipo: "guardado";
      comercio: string;
      total: number;
      /** La misma compra esperaba en la bandeja y salió de ahí. */
      resolvioPendiente?: boolean;
    }
  /** En la bandeja sin nada raro: el guardado automático está apagado. */
  | { tipo: "en-bandeja" }
  | { tipo: "pendiente"; motivo: string }
  | { tipo: "problema"; motivo: string };

/**
 * El texto a contestar por WhatsApp, o null si no corresponde contestar. No es
 * un chat: a lo sumo una respuesta por comprobante. En modo "problemas" sólo se
 * contesta cuando hay algo para hacer (no se pudo leer, quedó para revisar).
 */
export function textoRespuesta(
  desenlace: DesenlaceMensaje,
  modo: ModoRespuesta
): string | null {
  if (modo === "nunca") return null;
  switch (desenlace.tipo) {
    case "problema":
      return desenlace.motivo;
    case "pendiente":
      return `Quedó en la bandeja para revisar. ${desenlace.motivo}`;
    case "en-bandeja":
      return modo === "siempre" ? "Recibido: quedó en la bandeja para revisar." : null;
    case "guardado":
      return modo === "siempre"
        ? `Guardado: ${desenlace.comercio}, $ ${desenlace.total.toLocaleString("es-UY")}.${
            desenlace.resolvioPendiente
              ? " Era la misma compra que esperaba en la bandeja, así que la saqué de ahí."
              : ""
          }`
        : null;
  }
}

/** El largo máximo del cuerpo de un mensaje de texto de WhatsApp. */
export const MAXIMO_CARACTERES_WHATSAPP = 4096;

/**
 * Parte una respuesta en mensajes que entren en WhatsApp. Corta en el último
 * salto de párrafo que entre; si no hay, en un salto de línea, y si tampoco,
 * en un espacio. Sólo un bloque sin espacios más largo que el máximo se corta
 * a la mitad.
 * @param texto la respuesta completa
 * @param maximo caracteres por mensaje
 * @returns los mensajes, en orden y sin vacíos
 */
export function partirMensaje(
  texto: string,
  maximo: number = MAXIMO_CARACTERES_WHATSAPP
): string[] {
  const partes: string[] = [];
  let resto = texto.trim();
  while (resto.length > maximo) {
    const ventana = resto.slice(0, maximo + 1);
    const corte = [ventana.lastIndexOf("\n\n"), ventana.lastIndexOf("\n"), ventana.lastIndexOf(" ")]
      .find((i) => i > 0) ?? maximo;
    partes.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  if (resto) partes.push(resto);
  return partes.filter(Boolean);
}

/**
 * Pasa el Markdown que puede escribir el modelo al formato de WhatsApp:
 * `**negrita**` y `__negrita__` a `*negrita*`, los títulos `# x` a `*x*` y las
 * viñetas `* x` a `- x`, que si no WhatsApp las aparea con otro asterisco.
 */
export function formatoWhatsapp(texto: string): string {
  return texto
    .replace(/^(\s*)\*\s+/gm, "$1- ")
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "*$1*")
    .replace(/__(?=\S)([\s\S]*?\S)__/g, "*$1*")
    .replace(/^#{1,6}\s+(.+?)\s*#*$/gm, "*$1*");
}

/** Sin mensajes durante este tiempo, la próxima consulta por WhatsApp abre una conversación nueva. */
export const HORAS_SESION_WHATSAPP = 2;

/**
 * Si la sesión de WhatsApp venció: cada sesión es una conversación, y sin
 * cortarlas cada pregunta reenviaría todo el historial.
 * @param ultimaActividad ISO del último mensaje de la conversación
 */
export function sesionVencida(ultimaActividad: string, ahora: Date = new Date()): boolean {
  const desde = Date.parse(ultimaActividad);
  return (
    !Number.isFinite(desde) ||
    ahora.getTime() - desde > HORAS_SESION_WHATSAPP * 3_600_000
  );
}

/**
 * Una pregunta lista para comparar con otra: sin tildes, en minúsculas y con
 * los espacios colapsados. Los signos se conservan.
 */
export function normalizarPregunta(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Si la pregunta ya se hizo en la sesión. Una pregunta repetida en la misma
 * sesión se ignora: no llega a la IA ni se contesta.
 * @param anteriores las preguntas que la sesión ya tiene guardadas
 */
export function esPreguntaRepetida(texto: string, anteriores: string[]): boolean {
  const buscada = normalizarPregunta(texto);
  return anteriores.some((p) => normalizarPregunta(p) === buscada);
}

/** Si el mensaje pide empezar una conversación nueva: "nueva", sin importar mayúsculas, tildes ni signos. */
export function pideConversacionNueva(texto: string): boolean {
  const limpio = normalizarPregunta(texto).replace(/[^a-z\s]/g, "").trim();
  return limpio === "nueva" || limpio === "nueva conversacion";
}

/**
 * Pasado este tiempo sin resultado, un mensaje no se está procesando: se cortó.
 * Holgado a propósito — una lectura que encadena DGI, el proveedor y varios
 * modelos de IA puede pasar de los cinco minutos, y reintentar una que sigue
 * viva cargaría el comprobante dos veces.
 */
export const MINUTOS_PARA_DAR_POR_INTERRUMPIDO = 15;

export const PREFIJO_REINTENTO = "Reintentando desde ";

/** Lo que se anota como resultado mientras un mensaje interrumpido se reintenta. */
export function marcaDeReintento(ahora: Date): string {
  return `${PREFIJO_REINTENTO}${ahora.toISOString()}`;
}

/**
 * Si un mensaje registrado quedó a medio procesar: el proceso se reinició (o
 * se colgó) entre el 200 a Meta y el final de la lectura.
 * - `"interrumpido"`: nunca tuvo resultado. Se reintenta solo, una vez.
 * - `"reintento-interrumpido"`: también se cortó el reintento. Ya no se
 *   reintenta solo — una foto que tumba el proceso lo tumbaría en cada
 *   webhook —, sólo a pedido desde ajustes.
 * @returns null si el mensaje terminó o todavía puede estar procesándose.
 */
export function interrupcionDe(
  fila: { recibidoEn: string; resultado: string | null },
  ahora: Date = new Date()
): "interrumpido" | "reintento-interrumpido" | null {
  const esReintento = fila.resultado?.startsWith(PREFIJO_REINTENTO) ?? false;
  if (fila.resultado !== null && !esReintento) return null;

  const desde = Date.parse(
    esReintento ? fila.resultado!.slice(PREFIJO_REINTENTO.length) : fila.recibidoEn
  );
  const vencido =
    !Number.isFinite(desde) ||
    ahora.getTime() - desde > MINUTOS_PARA_DAR_POR_INTERRUMPIDO * 60_000;
  if (!vencido) return null;
  return esReintento ? "reintento-interrumpido" : "interrumpido";
}
