/**
 * Un turno del chat con el asistente: la pregunta, el ciclo de herramientas y
 * la respuesta guardada. Lo llaman la acción del chat web y el webhook de
 * WhatsApp, que no es una acción; por eso vive acá y no revalida.
 */
import "server-only";

import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  conversacionesIA,
  mensajesIA,
  registroChat,
  reportesAdjuntos,
} from "@/db/schema";
import type { CanalChat } from "@/db/tipos";
import {
  leerAjuste,
  leerApiKeyIA,
  leerModeloIA,
  leerModelosRespaldo,
  leerProveedorIA,
  leerTpmEfectivo,
} from "@/lib/config-server";
import {
  ESPERA_REINTENTO_MS,
  llamar,
  type MensajeIA,
  type ResultadoHerramienta,
} from "@/lib/ia-cliente";
import { hoyISO } from "@/lib/formato";
import { DECLARACIONES_HERRAMIENTAS } from "@/lib/chat-herramientas";
import { ejecutarHerramienta } from "@/lib/chat-consultas-server";
import { abrirTurno } from "@/lib/registro-chat-server";
import {
  estadoCuota,
  mensajeEspera,
  registrarUso,
  type EstadoCuota,
} from "@/lib/limitador-ia";
import {
  cadenaDeModelos,
  configDe,
  convieneOtroModelo,
  esProveedorValido,
  MIN_TOKENS_RESPUESTA_CHAT,
  presupuestoRespuesta,
  techoRespuestaChat,
  type ProveedorIA,
} from "@/lib/proveedores-ia";
import {
  agregarConsultas,
  ENCABEZADO_REPORTE,
  estimarTokensMensaje,
  type Consulta,
  LIMITE_CARACTERES_MENSAJE,
  limiteContexto,
  limpiarRespuestaChat,
  MARCA_RESPUESTA_CORTADA,
  podarHistorial,
  promptDelCanal,
  separarReporteAdjunto,
} from "@/lib/chat-ia";
import { podarAdjuntos } from "@/lib/adjuntos-chat-server";

export const TITULO_POR_DEFECTO = "Nueva conversación";
export const LARGO_MAX_TITULO = 80;

const MAX_VUELTAS_HERRAMIENTAS = 3;
const PLAZO_TURNO_MS = 120_000;
const MIN_PLAZO_VUELTA_MS = 5_000;
const RESERVA_TOKENS_TURNO = 15_000;
const TOKENS_DECLARACIONES = estimarTokensMensaje(
  JSON.stringify(DECLARACIONES_HERRAMIENTAS),
);

type VueltaPreparada =
  | { ok: true; tokensEntrada: number; maxTokens: number }
  | { ok: false; error: string; cuota?: EstadoCuota };

type IntentoTurno =
  | { tipo: "ok"; texto: string; truncado?: boolean; consultas: Consulta[] }
  | { tipo: "otroModelo"; error: string }
  | { tipo: "fallo"; error: string; cuota?: EstadoCuota };

export type MensajeChat = {
  id: number;
  rol: "user" | "assistant";
  contenido: string;
  tokensEstimados: number;
  esResumen: boolean;
  creadoEn: string;
  registroId: number | null;
};

/** Los mensajes de la conversación que no se archivaron, en orden de id. */
export async function mensajesVivos(conversacionId: number): Promise<MensajeChat[]> {
  return db
    .select({
      id: mensajesIA.id,
      rol: mensajesIA.rol,
      contenido: mensajesIA.contenido,
      tokensEstimados: mensajesIA.tokensEstimados,
      esResumen: mensajesIA.esResumen,
      creadoEn: mensajesIA.creadoEn,
      registroId: registroChat.id,
    })
    .from(mensajesIA)
    .leftJoin(registroChat, eq(registroChat.mensajeRespuestaId, mensajesIA.id))
    .where(
      and(
        eq(mensajesIA.conversacionId, conversacionId),
        isNull(mensajesIA.archivadoEn),
      ),
    )
    .orderBy(asc(mensajesIA.id));
}

/**
 * Crea una conversación nueva.
 * @param opciones `proveedor` y `modelo`: los elegidos para esta conversación;
 *   sin esto, el proveedor activo y su modelo de Ajustes. `canal` y
 *   `numeroWhatsapp`: de dónde se conversa (por defecto, la web).
 * @returns El id de la conversación creada.
 * @throws Si el proveedor no existe o no tiene API key configurada.
 */
export async function crearConversacion(
  opciones: {
    proveedor?: string;
    modelo?: string;
    canal?: CanalChat;
    numeroWhatsapp?: string;
  } = {},
): Promise<number> {
  const pedido = opciones.proveedor?.trim();
  if (pedido && !esProveedorValido(pedido)) {
    throw new Error(`El proveedor "${pedido}" no existe`);
  }
  const proveedor: ProveedorIA =
    pedido && esProveedorValido(pedido) ? pedido : await leerProveedorIA();
  if (!(await leerApiKeyIA(proveedor))) {
    throw new Error(
      `No hay API key configurada para ${configDe(proveedor).nombre}. Configurala en Ajustes.`,
    );
  }
  const modelo = opciones.modelo?.trim() || (await leerModeloIA(proveedor));
  const ahora = new Date().toISOString();

  const [fila] = await db
    .insert(conversacionesIA)
    .values({
      titulo: TITULO_POR_DEFECTO,
      proveedor,
      modelo,
      canal: opciones.canal ?? "web",
      numeroWhatsapp: opciones.numeroWhatsapp ?? null,
      creadaEn: ahora,
      actualizadaEn: ahora,
    })
    .returning({ id: conversacionesIA.id });
  return fila.id;
}

/**
 * Las preguntas que el usuario ya hizo en la conversación, sin el reporte
 * adjunto. Las de un turno fallido no están: el turno las borra.
 */
export async function preguntasDe(conversacionId: number): Promise<string[]> {
  const filas = await db
    .select({ contenido: mensajesIA.contenido })
    .from(mensajesIA)
    .where(
      and(eq(mensajesIA.conversacionId, conversacionId), eq(mensajesIA.rol, "user")),
    );
  return filas.map((f) => separarReporteAdjunto(f.contenido).pregunta);
}

/**
 * La sesión de WhatsApp más reciente de un número, o null si no tiene.
 * @returns su id, cuándo tuvo actividad por última vez y si ya tiene mensajes
 */
export async function ultimaSesionWhatsapp(
  numero: string,
): Promise<{ id: number; actualizadaEn: string; vacia: boolean } | null> {
  const [conv] = await db
    .select({ id: conversacionesIA.id, actualizadaEn: conversacionesIA.actualizadaEn })
    .from(conversacionesIA)
    .where(
      and(
        eq(conversacionesIA.canal, "whatsapp"),
        eq(conversacionesIA.numeroWhatsapp, numero),
      ),
    )
    .orderBy(desc(conversacionesIA.actualizadaEn), desc(conversacionesIA.id))
    .limit(1);
  if (!conv) return null;
  const [mensaje] = await db
    .select({ id: mensajesIA.id })
    .from(mensajesIA)
    .where(eq(mensajesIA.conversacionId, conv.id))
    .limit(1);
  return { ...conv, vacia: !mensaje };
}

export type ResultadoMensaje =
  | {
      ok: true;
      mensajeUsuario: MensajeChat;
      respuesta: MensajeChat;
      tokensContexto: number;
      limiteContexto: number;
      omitidos: number;
      cuota: EstadoCuota;
    }
  | {
      ok: false;
      error: string;
      textoDevuelto?: string;
      cuota?: EstadoCuota;
      registroId?: number;
    };

/**
 * Envía un mensaje del usuario a la conversación y guarda la respuesta del modelo.
 * @param conversacionId Conversación destino.
 * @param contenido Texto del mensaje.
 * @param adjuntoId Id del reporte preparado a concatenar antes de la pregunta.
 * @returns El mensaje y la respuesta guardados, o el error si algo falló. No
 *   revalida: lo hace quien llama.
 */export async function responderPregunta(
  conversacionId: number,
  contenido: string,
  adjuntoId?: number,
): Promise<ResultadoMensaje> {
  const pregunta = contenido.trim();
  if (!pregunta) return { ok: false, error: "El mensaje está vacío" };

  const adjunto =
    adjuntoId === undefined
      ? null
      : ((
          await db
            .select()
            .from(reportesAdjuntos)
            .where(
              and(
                eq(reportesAdjuntos.id, adjuntoId),
                eq(reportesAdjuntos.conversacionId, conversacionId),
              ),
            )
            .limit(1)
        )[0] ?? null);
  if (adjuntoId !== undefined && !adjunto) {
    return {
      ok: false,
      error: "El reporte adjunto ya no está disponible. Volvé a adjuntarlo.",
      textoDevuelto: pregunta,
    };
  }

  const textoFinal = adjunto
    ? `${ENCABEZADO_REPORTE}\n\n${adjunto.json.trim()}\n\n${pregunta}`
    : pregunta;

  if (textoFinal.length > LIMITE_CARACTERES_MENSAJE) {
    return {
      ok: false,
      error: `El mensaje es demasiado largo (${textoFinal.length.toLocaleString("es-UY")} caracteres, el máximo es ${LIMITE_CARACTERES_MENSAJE.toLocaleString("es-UY")}). ${
        adjunto
          ? "Probá con un período más corto en el reporte adjunto."
          : "Probá con un mensaje más corto."
      }`,
      textoDevuelto: pregunta,
    };
  }

  const [conv] = await db
    .select()
    .from(conversacionesIA)
    .where(eq(conversacionesIA.id, conversacionId))
    .limit(1);
  if (!conv) {
    return { ok: false, error: "La conversación no existe", textoDevuelto: pregunta };
  }
  if (!esProveedorValido(conv.proveedor)) {
    return {
      ok: false,
      error: "La conversación quedó atada a un proveedor que ya no existe. Creá una nueva.",
      textoDevuelto: pregunta,
    };
  }
  const proveedor: ProveedorIA = conv.proveedor;
  const config = configDe(proveedor);

  const apiKey = await leerApiKeyIA(proveedor);
  if (!apiKey) {
    return {
      ok: false,
      error: `No hay API key configurada para ${config.nombre}. Configurala en Ajustes.`,
      textoDevuelto: pregunta,
    };
  }

  const tokensMensaje = estimarTokensMensaje(textoFinal);
  const historial = await mensajesVivos(conversacionId);

  const limite = limiteContexto(
    proveedor,
    await leerTpmEfectivo(proveedor, conv.modelo),
  );
  const prompt = promptDelCanal(conv.canal);
  const tokensFijos = estimarTokensMensaje(prompt) + TOKENS_DECLARACIONES;

  const podado = podarHistorial(
    [
      ...historial,
      { rol: "user" as const, contenido: textoFinal, tokensEstimados: tokensMensaje },
    ],
    Math.max(0, limite - tokensFijos - RESERVA_TOKENS_TURNO),
  );

  const preparar = async (
    modelo: string,
    tokensTurno: number,
  ): Promise<VueltaPreparada> => {
    const tpm = await leerTpmEfectivo(proveedor, modelo);
    const tokensEntrada = podado.tokensEnviados + tokensFijos + tokensTurno;
    const maxTokens = presupuestoRespuesta(
      proveedor,
      tokensEntrada,
      { techo: techoRespuestaChat(proveedor), piso: MIN_TOKENS_RESPUESTA_CHAT },
      tpm,
    );
    if (maxTokens === null) {
      return {
        ok: false,
        error: `La consulta no entra en la cuota por minuto de ${config.nombre} (${tpm} tokens). Probá con un mensaje más corto o sin reporte adjunto.`,
      };
    }
    const cuota = await estadoCuota(proveedor, modelo, tokensEntrada + maxTokens);
    if (cuota.esperaMs > 0) {
      return {
        ok: false,
        error: mensajeEspera(cuota, config.nombre, modelo),
        cuota,
      };
    }
    return { ok: true, tokensEntrada, maxTokens };
  };

  const primeraDelPrincipal = await preparar(conv.modelo, 0);
  if (!primeraDelPrincipal.ok) {
    return {
      ok: false,
      error: primeraDelPrincipal.error,
      textoDevuelto: pregunta,
      ...(primeraDelPrincipal.cuota ? { cuota: primeraDelPrincipal.cuota } : {}),
    };
  }

  const ahora = new Date().toISOString();
  const [insertado] = await db
    .insert(mensajesIA)
    .values({
      conversacionId,
      rol: "user",
      contenido: textoFinal,
      tokensEstimados: tokensMensaje,
      creadoEn: ahora,
    })
    .returning();

  const inicio = Date.now();
  const originales = new Map(historial.map((m) => [m.id, m.contenido]));
  const registro = abrirTurno({
    conversacionId,
    modelo: conv.modelo,
    pregunta,
    conAdjunto: adjunto !== null,
    tokensFijos,
    enviado: podado.mensajes.map((m) => {
      const tokensEstimados = estimarTokensMensaje(m.contenido);
      if (!("id" in m)) {
        return { mensajeId: null, rol: m.rol, tokensEstimados, contenido: m.contenido };
      }
      return {
        mensajeId: m.id,
        rol: m.rol,
        tokensEstimados,
        ...(originales.get(m.id) !== m.contenido ? { recortado: true } : {}),
      };
    }),
  });
  const totales = {
    vueltas: 0,
    tokensEstimados: 0,
    tokensEntrada: undefined as number | undefined,
    tokensSalida: undefined as number | undefined,
  };
  const cerrarRegistro = (
    resultado: "ok" | "error",
    extra: { error?: string; mensajeRespuestaId?: number; modeloRespuesta?: string },
  ) =>
    registro.cerrar({
      resultado,
      ...extra,
      ...totales,
      duracionMs: Date.now() - inicio,
    });

  const fallar = async (
    error: string,
    cuota?: EstadoCuota,
  ): Promise<ResultadoMensaje> => {
    await db.delete(mensajesIA).where(eq(mensajesIA.id, insertado.id));
    cerrarRegistro("error", { error });
    return {
      ok: false,
      error,
      textoDevuelto: pregunta,
      ...(cuota ? { cuota } : {}),
      ...(registro.id !== null ? { registroId: registro.id } : {}),
    };
  };

  const mensajesHistorial: MensajeIA[] = podado.mensajes.map(
    ({ rol, contenido }) => ({ rol, contenido }),
  );
  const timeoutChat = await leerAjuste("iaTimeoutChatMs");
  const hoy = hoyISO();

  const intentarCon = async (
    modelo: string,
    primera: VueltaPreparada & { ok: true },
    hayRespaldo: boolean,
  ): Promise<IntentoTurno> => {
    const turno: MensajeIA[] = [];
    const consultas: Consulta[] = [];
    let tokensTurno = 0;
    let vuelta = primera;

    for (let n = 0; ; n++) {
      const restante = PLAZO_TURNO_MS - (Date.now() - inicio);
      if (restante < MIN_PLAZO_VUELTA_MS) {
        return {
          tipo: "fallo",
          error:
            "El asistente tardó demasiado en responder. Probá de nuevo con una pregunta más acotada.",
        };
      }
      if (n > 0) {
        const siguiente = await preparar(modelo, tokensTurno);
        if (!siguiente.ok) {
          return {
            tipo: "fallo",
            error: `La pregunta necesitó varias consultas al modelo y se llegó a un límite. ${siguiente.error}`,
            cuota: siguiente.cuota,
          };
        }
        vuelta = siguiente;
      }
      const permitir = n < MAX_VUELTAS_HERRAMIENTAS && restante >= timeoutChat;

      await registrarUso(proveedor, modelo, vuelta.tokensEntrada + vuelta.maxTokens, "chat");
      totales.vueltas += 1;
      totales.tokensEstimados += vuelta.tokensEntrada;
      const inicioLlamada = Date.now();
      const r = await llamar(
        proveedor,
        apiKey,
        modelo,
        {
          systemPrompt: prompt,
          mensajes: [...mensajesHistorial, ...turno],
          herramientas: { declaraciones: DECLARACIONES_HERRAMIENTAS, permitir },
          timeoutMs: Math.min(timeoutChat, restante),
          reintentos:
            !hayRespaldo && restante >= 2 * timeoutChat + ESPERA_REINTENTO_MS ? 1 : 0,
        },
        vuelta.maxTokens,
      );
      const duracionLlamada = Date.now() - inicioLlamada;
      if (!r.ok) {
        registro.paso({
          tipo: "modelo",
          modelo,
          duracionMs: duracionLlamada,
          tokensEstimados: vuelta.tokensEntrada,
          status: r.status ?? null,
          error: r.error,
        });
        return {
          tipo: convieneOtroModelo(r.status) ? "otroModelo" : "fallo",
          error: r.error,
        };
      }
      if (r.tokensEntrada !== undefined) {
        totales.tokensEntrada = (totales.tokensEntrada ?? 0) + r.tokensEntrada;
      }
      if (r.tokensSalida !== undefined) {
        totales.tokensSalida = (totales.tokensSalida ?? 0) + r.tokensSalida;
      }
      registro.paso({
        tipo: "modelo",
        modelo,
        duracionMs: duracionLlamada,
        tokensEstimados: vuelta.tokensEntrada,
        status: r.status,
        finishReason: r.finishReason ?? null,
        tokensEntrada: r.tokensEntrada ?? null,
        tokensSalida: r.tokensSalida ?? null,
        texto: r.texto || null,
        llamadas: r.llamadas.length > 0 ? JSON.stringify(r.llamadas) : null,
      });

      if (!permitir || r.llamadas.length === 0) {
        return { tipo: "ok", texto: r.texto, truncado: r.truncado, consultas };
      }

      const ejecutadas = await Promise.all(
        r.llamadas.map(async (l) => {
          const inicioHerramienta = Date.now();
          const resultado = await ejecutarHerramienta(l.nombre, l.args, hoy);
          return { ...resultado, duracionMs: Date.now() - inicioHerramienta };
        }),
      );
      r.llamadas.forEach((l, i) =>
        registro.paso({
          tipo: "herramienta",
          duracionMs: ejecutadas[i].duracionMs,
          herramienta: l.nombre,
          parametros: JSON.stringify(l.args),
          resultado: JSON.stringify(ejecutadas[i].respuesta),
          error:
            typeof ejecutadas[i].respuesta.error === "string"
              ? ejecutadas[i].respuesta.error
              : null,
        }),
      );
      const resultados: ResultadoHerramienta[] = r.llamadas.map((l, i) => ({
        ...(l.id ? { id: l.id } : {}),
        nombre: l.nombre,
        respuesta: ejecutadas[i].respuesta,
      }));
      turno.push(
        { rol: "assistant", contenido: "", partes: r.partes },
        { rol: "user", contenido: "", resultados },
      );
      tokensTurno +=
        estimarTokensMensaje(JSON.stringify(r.partes)) +
        estimarTokensMensaje(JSON.stringify(resultados));
      for (const e of ejecutadas) if (e.consulta) consultas.push(e.consulta);
    }
  };

  const modelos = cadenaDeModelos(conv.modelo, await leerModelosRespaldo(proveedor));
  const sinRespuesta: string[] = [];
  let errorPrincipal: string | null = null;
  let final: (IntentoTurno & { tipo: "ok" }) | null = null;
  let modeloRespuesta = conv.modelo;

  for (const [i, modelo] of modelos.entries()) {
    const primera = modelo === conv.modelo ? primeraDelPrincipal : await preparar(modelo, 0);
    if (!primera.ok) continue;
    const intento = await intentarCon(modelo, primera, i < modelos.length - 1);
    if (intento.tipo === "ok") {
      final = intento;
      modeloRespuesta = modelo;
      break;
    }
    errorPrincipal ??= intento.error;
    if (intento.tipo === "fallo") {
      return fallar(modelo === conv.modelo ? intento.error : errorPrincipal, intento.cuota);
    }
    sinRespuesta.push(modelo);
  }

  if (!final) {
    const respaldos = sinRespuesta.filter((m) => m !== conv.modelo);
    return fallar(
      respaldos.length > 0
        ? `${errorPrincipal} Tampoco respondieron los modelos de respaldo (${respaldos.join(", ")}).`
        : (errorPrincipal ?? "El proveedor no respondió."),
    );
  }

  const limpio = marcarSiCortada(limpiarRespuestaChat(final.texto), final.truncado);
  if (!limpio) {
    return fallar(
      "El modelo devolvió una respuesta vacía. Probá de nuevo o cambiá de modelo en Ajustes.",
    );
  }
  const contenidoRespuesta = agregarConsultas(
    limpio,
    final.consultas,
    modeloRespuesta === conv.modelo
      ? undefined
      : `Respondió ${modeloRespuesta} porque ${conv.modelo} no estaba disponible.`,
  );

  const respondidoEn = new Date().toISOString();
  const [respuesta] = await db
    .insert(mensajesIA)
    .values({
      conversacionId,
      rol: "assistant",
      contenido: contenidoRespuesta,
      tokensEstimados: estimarTokensMensaje(contenidoRespuesta),
      creadoEn: respondidoEn,
    })
    .returning();
  cerrarRegistro("ok", { mensajeRespuestaId: respuesta.id, modeloRespuesta });

  await db
    .update(conversacionesIA)
    .set({
      actualizadaEn: respondidoEn,
      ...(conv.titulo === TITULO_POR_DEFECTO
        ? { titulo: tituloDesde(pregunta) }
        : {}),
    })
    .where(eq(conversacionesIA.id, conversacionId));

  if (adjunto) {
    await db
      .update(reportesAdjuntos)
      .set({ pendiente: false, usadoEn: adjunto.usadoEn ?? respondidoEn })
      .where(eq(reportesAdjuntos.id, adjunto.id));
    await podarAdjuntos(conversacionId);
  }

  const mensajeUsuario: MensajeChat = {
    id: insertado.id,
    rol: "user",
    contenido: insertado.contenido,
    tokensEstimados: insertado.tokensEstimados,
    esResumen: insertado.esResumen,
    creadoEn: insertado.creadoEn,
    registroId: null,
  };

  return {
    ok: true,
    mensajeUsuario,
    respuesta: {
      id: respuesta.id,
      rol: "assistant",
      contenido: respuesta.contenido,
      tokensEstimados: respuesta.tokensEstimados,
      esResumen: respuesta.esResumen,
      creadoEn: respuesta.creadoEn,
      registroId: registro.id,
    },
    tokensContexto:
      historial.reduce((acc, m) => acc + m.tokensEstimados, 0) +
      mensajeUsuario.tokensEstimados +
      respuesta.tokensEstimados,
    limiteContexto: limite,
    omitidos: podado.omitidos,
    cuota: await estadoCuota(proveedor, conv.modelo, 0),
  };
}
function marcarSiCortada(texto: string, truncado: boolean | undefined): string {
  return texto && truncado ? texto + MARCA_RESPUESTA_CORTADA : texto;
}

function tituloDesde(pregunta: string): string {
  const primeraLinea = pregunta.split("\n")[0].trim();
  if (primeraLinea.length <= LARGO_MAX_TITULO) {
    return primeraLinea || TITULO_POR_DEFECTO;
  }
  return `${primeraLinea.slice(0, LARGO_MAX_TITULO - 1).trimEnd()}…`;
}
