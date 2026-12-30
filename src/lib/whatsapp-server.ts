/**
 * Configuración y llamadas a la API de WhatsApp (Cloud API de Meta). Sin "use
 * server": acá se leen el token y el secreto de la app completos, y todo lo que
 * exporta un módulo "use server" es invocable desde el navegador.
 */
import "server-only";

import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull, like, or } from "drizzle-orm";
import { db } from "@/db";
import { mensajesWhatsapp } from "@/db/schema";
import { borrarConfig, escribirConfig, leerConfig } from "@/lib/config-server";
import {
  recibirImagen,
  recibirLink,
  type ResultadoRecepcion,
} from "@/lib/entrantes-recepcion";
import { registrarFallas } from "@/lib/entrantes-server";
import {
  MODOS_RESPUESTA,
  PREFIJO_REINTENTO,
  esPreguntaRepetida,
  formatoWhatsapp,
  interrupcionDe,
  marcaDeReintento,
  parsearNumeros,
  partirMensaje,
  pideConversacionNueva,
  sesionVencida,
  textoRespuesta,
  type DesenlaceMensaje,
  type MensajeEntrante,
  type ModoRespuesta,
} from "@/lib/whatsapp";
import { mensajeDe } from "@/lib/resultado";
import {
  crearConversacion,
  preguntasDe,
  responderPregunta,
  ultimaSesionWhatsapp,
} from "@/lib/chat-turno-server";
import { separarConsultas } from "@/lib/chat-ia";

export const CLAVES_WHATSAPP = {
  activo: "whatsapp_activo",
  token: "whatsapp_token",
  appSecret: "whatsapp_app_secret",
  verifyToken: "whatsapp_verify_token",
  phoneNumberId: "whatsapp_phone_number_id",
  numeros: "whatsapp_numeros_autorizados",
  respuesta: "whatsapp_respuesta",
  consultas: "whatsapp_consultas",
  urlBase: "whatsapp_url_base",
  timeoutMs: "whatsapp_timeout_ms",
} as const;

/**
 * Sin versión en la ruta: Meta usa la versión por defecto de la app, y una
 * versión fija acá vencería sola con el tiempo. Se puede fijar desde ajustes.
 */
export const URL_BASE_WHATSAPP = "https://graph.facebook.com";
export const TIMEOUT_WHATSAPP_MS = 30_000;
/** WhatsApp comprime las fotos muy por debajo de esto; es un tope de cordura. */
const MAXIMO_IMAGEN_BYTES = 16 * 1024 * 1024;

export type ConfigWhatsapp = {
  activo: boolean;
  token: string | null;
  appSecret: string | null;
  verifyToken: string;
  phoneNumberId: string;
  numeros: string[];
  respuesta: ModoRespuesta;
  /** Si los mensajes de texto van al asistente. Prendido salvo que se haya guardado "0". */
  consultas: boolean;
  urlBase: string;
  timeoutMs: number;
};

/**
 * El token de verificación se genera la primera vez y queda fijo: es lo que se
 * pega en Meta, y cambiarlo solo rompería la suscripción.
 */
export async function leerConfigWhatsapp(): Promise<ConfigWhatsapp> {
  const leer = (clave: keyof typeof CLAVES_WHATSAPP) =>
    leerConfig(CLAVES_WHATSAPP[clave]);

  let verifyToken = await leer("verifyToken");
  if (!verifyToken) {
    verifyToken = randomBytes(24).toString("hex");
    await escribirConfig(CLAVES_WHATSAPP.verifyToken, verifyToken);
  }

  const respuesta = await leer("respuesta");
  const timeout = Number(await leer("timeoutMs"));
  return {
    activo: (await leer("activo")) === "1",
    token: await leer("token"),
    appSecret: await leer("appSecret"),
    verifyToken,
    phoneNumberId: (await leer("phoneNumberId")) ?? "",
    numeros: parsearNumeros((await leer("numeros")) ?? ""),
    respuesta: MODOS_RESPUESTA.find((m) => m === respuesta) ?? "problemas",
    consultas: (await leer("consultas")) !== "0",
    urlBase: ((await leer("urlBase")) ?? URL_BASE_WHATSAPP).replace(/\/+$/, ""),
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : TIMEOUT_WHATSAPP_MS,
  };
}

export async function escribirConfigWhatsapp(
  clave: keyof typeof CLAVES_WHATSAPP,
  valor: string | null
) {
  if (valor === null || valor === "") await borrarConfig(CLAVES_WHATSAPP[clave]);
  else await escribirConfig(CLAVES_WHATSAPP[clave], valor);
}

async function llamarMeta(
  config: ConfigWhatsapp,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  if (!config.token) throw new Error("Falta el token de acceso de WhatsApp.");
  const res = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${config.token}` },
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!res.ok) {
    const cuerpo = await res.text().catch(() => "");
    let detalle = cuerpo.slice(0, 200);
    try {
      detalle = JSON.parse(cuerpo)?.error?.message ?? detalle;
    } catch {}
    throw new Error(`Meta respondió ${res.status}: ${detalle}`);
  }
  return res;
}

/** Baja la foto de un mensaje: Meta da primero una URL temporal y después el archivo. */
async function descargarImagen(config: ConfigWhatsapp, mediaId: string): Promise<Buffer> {
  const meta = await llamarMeta(config, `${config.urlBase}/${mediaId}`);
  const { url } = (await meta.json()) as { url?: string };
  if (!url) throw new Error("Meta no devolvió la dirección de la foto.");

  const archivo = await llamarMeta(config, url);
  const imagen = Buffer.from(await archivo.arrayBuffer());
  if (imagen.byteLength > MAXIMO_IMAGEN_BYTES) {
    throw new Error("La foto es demasiado grande.");
  }
  return imagen;
}

async function enviarTexto(config: ConfigWhatsapp, para: string, texto: string) {
  await llamarMeta(config, `${config.urlBase}/${config.phoneNumberId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: para,
      type: "text",
      text: { body: texto },
    }),
  });
}

/**
 * Marca el mensaje como leído y, si va a haber respuesta, muestra
 * "escribiendo…" mientras el asistente trabaja. Meta lo apaga sola a los 25
 * segundos o al llegar la respuesta. Que falle no corta nada: sólo se loguea.
 */
async function marcarLeido(config: ConfigWhatsapp, mensajeId: string, escribiendo: boolean) {
  await llamarMeta(config, `${config.urlBase}/${config.phoneNumberId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      status: "read",
      message_id: mensajeId,
      ...(escribiendo ? { typing_indicator: { type: "text" } } : {}),
    }),
  }).catch((e) => console.error("WhatsApp: no se pudo marcar el mensaje como leído", e));
}

/**
 * Comprueba token e id del número contra Meta sin mandar ningún mensaje.
 * @returns El número tal como lo muestra Meta.
 */
export async function probarConexionWhatsapp(): Promise<string> {
  const config = await leerConfigWhatsapp();
  if (!config.phoneNumberId) throw new Error("Falta el id del número de WhatsApp.");
  const res = await llamarMeta(
    config,
    `${config.urlBase}/${config.phoneNumberId}?fields=display_phone_number,verified_name`
  );
  const datos = (await res.json()) as {
    display_phone_number?: string;
    verified_name?: string;
  };
  return [datos.display_phone_number, datos.verified_name].filter(Boolean).join(" · ");
}

const REENVIAR_FOTO =
  "Se cortó la lectura de una foto que mandaste y ya no la puedo recuperar: mandámela de nuevo.";

/** Pasa el resultado de recibir un comprobante a lo que se contesta. */
async function desenlaceDeRecepcion(
  recepcion: Promise<ResultadoRecepcion>,
  que: "la foto" | "el link"
): Promise<DesenlaceMensaje> {
  try {
    const r = await recepcion;
    if (!r.ok) return { tipo: "problema", motivo: r.mensaje };
    if (r.destino === "gasto") {
      return {
        tipo: "guardado",
        comercio: r.comercio,
        total: r.total,
        resolvioPendiente: r.resolvioPendiente,
      };
    }
    if (r.estado === "error") {
      return {
        tipo: "problema",
        motivo: `No pude leer el comprobante: ${r.error ?? "sin detalle"} Quedó en la bandeja para reintentar.`,
      };
    }
    return r.pendientePor
      ? { tipo: "pendiente", motivo: r.pendientePor }
      : { tipo: "en-bandeja" };
  } catch (e) {
    return {
      tipo: "problema",
      motivo: `No pude procesar ${que}: ${mensajeDe(e, "error desconocido")}`,
    };
  }
}

/**
 * Un link de DGI se recibe como el QR que es; lo demás tiene que ser una foto.
 * En un reintento, que Meta ya no entregue el archivo es lo esperable: lo único
 * que sirve decir es que hay que mandar la foto otra vez.
 */
async function desenlaceDe(
  config: ConfigWhatsapp,
  mensaje: MensajeEntrante,
  esReintento: boolean
): Promise<DesenlaceMensaje> {
  if (mensaje.linkCfe) {
    return desenlaceDeRecepcion(
      recibirLink(mensaje.linkCfe, "whatsapp", mensaje.id),
      "el link"
    );
  }
  if (!mensaje.mediaId) {
    return {
      tipo: "problema",
      motivo: config.consultas
        ? "Sólo leo comprobantes y preguntas escritas: mandame la foto del ticket, el link de su QR o escribime la pregunta."
        : "Sólo leo comprobantes: mandame la foto del ticket o el link de su QR.",
    };
  }

  let imagen: Buffer;
  try {
    imagen = await descargarImagen(config, mensaje.mediaId);
  } catch (e) {
    registrarFallas(
      [
        {
          paso: "Descarga de la foto desde Meta",
          detalle: mensajeDe(e, "error desconocido"),
        },
      ],
      "whatsapp",
      mensaje.id
    );
    return {
      tipo: "problema",
      motivo: esReintento
        ? REENVIAR_FOTO
        : `No pude procesar la foto: ${mensajeDe(e, "error desconocido")}`,
    };
  }

  return desenlaceDeRecepcion(recibirImagen(imagen, "whatsapp", mensaje.id), "la foto");
}

function resumenDesenlace(d: DesenlaceMensaje): string {
  switch (d.tipo) {
    case "guardado":
      return `Guardado solo: ${d.comercio}${
        d.resolvioPendiente ? " (era la misma compra que esperaba en la bandeja)" : ""
      }`;
    case "en-bandeja":
      return "En la bandeja";
    case "pendiente":
      return `En la bandeja: ${d.motivo}`;
    case "problema":
      return d.motivo;
  }
}

const CONVERSACION_NUEVA =
  "Listo, empezamos una conversación nueva. ¿Qué querés saber de tus gastos?";

/**
 * Las consultas de un mismo número van de a una: dos preguntas seguidas en la
 * misma conversación no pueden correr a la vez, porque cada turno lee el
 * historial y guarda su pregunta y su respuesta. Esperar el turno anterior es
 * también lo que permite reconocer la segunda de dos preguntas iguales.
 */
const colasPorNumero = new Map<string, Promise<unknown>>();

function enCola<T>(numero: string, tarea: () => Promise<T>): Promise<T> {
  const esta = (colasPorNumero.get(numero) ?? Promise.resolve()).then(tarea, tarea);
  const fin = esta.catch(() => {});
  colasPorNumero.set(numero, fin);
  void fin.then(() => {
    if (colasPorNumero.get(numero) === fin) colasPorNumero.delete(numero);
  });
  return esta;
}

/**
 * La conversación donde va una consulta: la sesión abierta del número, o una
 * nueva si no tiene, si la última venció o si pidió una nueva. Una sesión sin
 * mensajes se reutiliza en vez de dejar otra vacía.
 */
async function sesionPara(numero: string, nueva: boolean): Promise<number> {
  const sesion = await ultimaSesionWhatsapp(numero);
  if (sesion && (sesion.vacia || (!nueva && !sesionVencida(sesion.actualizadaEn)))) {
    return sesion.id;
  }
  return crearConversacion({ canal: "whatsapp", numeroWhatsapp: numero });
}

/**
 * Le pasa una pregunta escrita al asistente y contesta por WhatsApp. Si el
 * turno falla, contesta el mismo error que se vería en la web. Una pregunta
 * que ya se hizo en la sesión se ignora: no llega a la IA ni se contesta. Las
 * de un turno fallido no cuentan, porque el turno las borra: reenviarla es
 * reintentar.
 * @returns lo que se anota como resultado del mensaje
 */
async function responderConsulta(
  config: ConfigWhatsapp,
  mensaje: MensajeEntrante,
  texto: string
): Promise<string> {
  const { respuesta, resultado } = await enCola(mensaje.remitente, async () => {
    try {
      const nueva = pideConversacionNueva(texto);
      const conversacionId = await sesionPara(mensaje.remitente, nueva);
      if (!nueva && esPreguntaRepetida(texto, await preguntasDe(conversacionId))) {
        await marcarLeido(config, mensaje.id, false);
        return { respuesta: null, resultado: "Ignorado: pregunta repetida en la sesión" };
      }
      await marcarLeido(config, mensaje.id, true);
      if (nueva) return { respuesta: CONVERSACION_NUEVA, resultado: "Conversación nueva" };

      const r = await responderPregunta(conversacionId, texto);
      if (!r.ok) return { respuesta: r.error, resultado: `Consulta con error: ${r.error}` };
      const { texto: contenido, aviso } = separarConsultas(r.respuesta.contenido);
      return {
        respuesta: aviso ? `${contenido}\n\n_${aviso}_` : contenido,
        resultado: "Consulta respondida",
      };
    } catch (e) {
      const error = mensajeDe(e, "error desconocido");
      return { respuesta: `No pude responder: ${error}`, resultado: `Consulta con error: ${error}` };
    }
  });

  if (respuesta === null) return resultado;
  try {
    for (const parte of partirMensaje(formatoWhatsapp(respuesta))) {
      await enviarTexto(config, mensaje.remitente, parte);
    }
  } catch (e) {
    return `${resultado} (no se pudo contestar: ${mensajeDe(e, "error")})`;
  }
  return resultado;
}

/**
 * Deja constancia de un mensaje entrante ya autenticado por la firma del
 * webhook. Es síncrono y se llama antes de contestarle el 200 a Meta: a partir
 * de ahí Meta no lo vuelve a entregar, así que lo que no quede escrito acá se
 * pierde si el proceso se reinicia.
 *
 * El insert es además el candado contra entregas repetidas.
 * @returns false si el id ya estaba: otro pedido ya se ocupó (o se está ocupando).
 */
export function registrarMensaje(mensaje: MensajeEntrante): boolean {
  const nuevo = db
    .insert(mensajesWhatsapp)
    .values({
      id: mensaje.id,
      recibidoEn: new Date().toISOString(),
      remitente: mensaje.remitente,
      mediaId: mensaje.mediaId,
      linkCfe: mensaje.linkCfe ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: mensajesWhatsapp.id })
    .get();
  return Boolean(nuevo);
}

/**
 * Procesa un mensaje que ya pasó por `registrarMensaje`. De un número no
 * autorizado se deja registro y nada más: ni se baja la foto ni se contesta.
 * Un texto va al asistente si las consultas están prendidas; si no, recibe la
 * misma respuesta que cualquier mensaje que no es un comprobante. Uno con el
 * link de DGI de un comprobante no es una pregunta: se lee como su QR.
 */
export async function procesarMensajeRegistrado(
  mensaje: MensajeEntrante,
  { esReintento = false }: { esReintento?: boolean } = {}
) {
  const config = await leerConfigWhatsapp();

  const anotar = (resultado: string) =>
    db
      .update(mensajesWhatsapp)
      .set({ resultado })
      .where(eq(mensajesWhatsapp.id, mensaje.id))
      .run();

  if (!config.numeros.includes(mensaje.remitente)) {
    anotar("Ignorado: número no autorizado");
    return;
  }

  if (!mensaje.mediaId && mensaje.texto && config.consultas) {
    anotar(await responderConsulta(config, mensaje, mensaje.texto));
    return;
  }

  const desenlace = await desenlaceDe(config, mensaje, esReintento);
  anotar(resumenDesenlace(desenlace));

  const texto = textoRespuesta(desenlace, config.respuesta);
  if (texto) {
    await enviarTexto(config, mensaje.remitente, texto).catch((e) =>
      anotar(
        `${resumenDesenlace(desenlace)} (no se pudo contestar: ${mensajeDe(e, "error")})`
      )
    );
  }
}

function filasSinTerminar() {
  return db
    .select()
    .from(mensajesWhatsapp)
    .where(
      or(
        isNull(mensajesWhatsapp.resultado),
        like(mensajesWhatsapp.resultado, `${PREFIJO_REINTENTO}%`)
      )
    )
    .all();
}

/** Cuántos mensajes quedaron a medio procesar (los que "Reintentar" retomaría). */
export function contarMensajesInterrumpidos(): number {
  const ahora = new Date();
  return filasSinTerminar().filter((f) => interrupcionDe(f, ahora) !== null).length;
}

/**
 * Retoma los mensajes que quedaron a medio procesar por un reinicio. Tomar uno
 * es un update condicionado al resultado que se leyó: si otro pedido lo tomó
 * entre medio, este no lo procesa de nuevo. Uno sin `mediaId` ni
 * `linkCfe` (no era un comprobante, o es anterior a que se guardaran) se cierra
 * sin reintentar.
 * @param incluirReintentados También los que ya se reintentaron y se volvieron
 *   a cortar. Sólo a pedido del usuario: solos se reintentan una única vez.
 * @returns Cuántos se retomaron.
 */
export async function reintentarMensajesInterrumpidos({
  incluirReintentados = false,
}: { incluirReintentados?: boolean } = {}): Promise<number> {
  const ahora = new Date();
  let retomados = 0;

  for (const fila of filasSinTerminar()) {
    const interrupcion = interrupcionDe(fila, ahora);
    if (!interrupcion) continue;
    if (interrupcion === "reintento-interrumpido" && !incluirReintentados) continue;

    const tomado = db
      .update(mensajesWhatsapp)
      .set({ resultado: marcaDeReintento(new Date()) })
      .where(
        and(
          eq(mensajesWhatsapp.id, fila.id),
          fila.resultado === null
            ? isNull(mensajesWhatsapp.resultado)
            : eq(mensajesWhatsapp.resultado, fila.resultado)
        )
      )
      .returning({ id: mensajesWhatsapp.id })
      .get();
    if (!tomado) continue;
    retomados++;

    if (!fila.mediaId && !fila.linkCfe) {
      db.update(mensajesWhatsapp)
        .set({ resultado: "Interrumpido: no quedó un comprobante para reintentar" })
        .where(eq(mensajesWhatsapp.id, fila.id))
        .run();
      continue;
    }

    await procesarMensajeRegistrado(
      {
        id: fila.id,
        remitente: fila.remitente,
        mediaId: fila.mediaId,
        ...(fila.linkCfe ? { linkCfe: fila.linkCfe } : {}),
      },
      { esReintento: true }
    ).catch((e) => console.error("WhatsApp: no se pudo reintentar el mensaje", e));
  }
  return retomados;
}

export async function ultimoMensajeWhatsapp() {
  return (
    db
      .select()
      .from(mensajesWhatsapp)
      .orderBy(desc(mensajesWhatsapp.recibidoEn))
      .limit(1)
      .get() ?? null
  );
}
