import {
  configDe,
  type ConfigProveedor,
  type ProveedorIA,
} from "@/lib/proveedores-ia";
import { leerAjuste, leerUrlIA } from "@/lib/config-server";
import { cuerpoOpenAI, leerRespuestaOpenAI } from "@/lib/openai-responses";

export type ImagenAdjunta = { base64: string; mimeType: string };

export type ParteIA = Record<string, unknown>;

/** Lo que devolvió una herramienta, para mandárselo al modelo en su formato. */
export type ResultadoHerramienta = {
  id?: string;
  nombre: string;
  respuesta: Record<string, unknown>;
};

/**
 * Un turno de la conversación. `partes` es el turno del modelo tal como lo
 * devolvió su proveedor (partes de Gemini con su `thoughtSignature`, o ítems
 * de OpenAI con su razonamiento cifrado) y se reenvía tal cual en lugar de
 * `contenido`. `resultados` son las respuestas de las herramientas que pidió.
 */
export type MensajeIA = {
  rol: "user" | "assistant";
  contenido: string;
  imagen?: ImagenAdjunta;
  partes?: ParteIA[];
  resultados?: ResultadoHerramienta[];
};

export type DeclaracionHerramienta = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type LlamadaHerramienta = {
  id?: string;
  nombre: string;
  args: Record<string, unknown>;
};

/**
 * @property herramientas declaraciones a mandar; con `permitir: false` el
 * modelo las ve pero tiene que responder con texto.
 */
export type OpcionesLlamada = {
  systemPrompt?: string;
  mensajes: MensajeIA[];
  timeoutMs?: number;
  reintentos?: number;
  herramientas?: { declaraciones: DeclaracionHerramienta[]; permitir: boolean };
};

/**
 * @property llamadas herramientas que pidió el modelo, en orden.
 * @property partes las partes del turno del modelo tal como llegaron, para reenviarlas.
 */
export type RespuestaIA =
  | {
      ok: true;
      texto: string;
      truncado?: boolean;
      tokensEntrada?: number;
      tokensSalida?: number;
      llamadas: LlamadaHerramienta[];
      partes: ParteIA[];
      status: number;
      finishReason?: string;
    }
  | { ok: false; error: string; reintentable: boolean; status?: number };

export const ESPERA_REINTENTO_MS = 2000;

/**
 * Llama al proveedor de IA configurado, reintentando ante fallos transitorios.
 * @param proveedor proveedor de IA a usar.
 * @param apiKey API key del proveedor.
 * @param modelo modelo a invocar.
 * @param opciones mensajes y configuración de la llamada.
 * @param maxTokens techo de tokens de salida.
 * @returns la respuesta del proveedor, o el error si falló.
 */
export async function llamar(
  proveedor: ProveedorIA,
  apiKey: string,
  modelo: string,
  opciones: OpcionesLlamada,
  maxTokens: number,
): Promise<RespuestaIA> {
  const reintentos = opciones.reintentos ?? 0;

  for (let intento = 0; ; intento++) {
    const r = await unaLlamada(proveedor, apiKey, modelo, opciones, maxTokens);
    if (r.ok || !r.reintentable || intento >= reintentos) return r;
    await new Promise((resolve) => setTimeout(resolve, ESPERA_REINTENTO_MS));
  }
}

async function unaLlamada(
  proveedor: ProveedorIA,
  apiKey: string,
  modelo: string,
  opciones: OpcionesLlamada,
  maxTokens: number,
): Promise<RespuestaIA> {
  const config = configDe(proveedor);
  const url = await leerUrlIA(proveedor);
  if (!url) {
    return {
      ok: false,
      error: `El proveedor ${config.nombre} no tiene URL configurada`,
      reintentable: false,
    };
  }
  const timeoutMs = opciones.timeoutMs ?? (await leerAjuste("iaTimeoutMs"));

  try {
    return config.formato === "openai-responses"
      ? await llamarOpenAI(config, url, apiKey, modelo, opciones, maxTokens, timeoutMs)
      : await llamarGemini(config, url, apiKey, modelo, opciones, maxTokens, timeoutMs);
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") {
      return {
        ok: false,
        error: "El proveedor no respondió a tiempo",
        reintentable: true,
      };
    }
    return {
      ok: false,
      error: "No se pudo conectar con el proveedor",
      reintentable: true,
    };
  }
}

/**
 * Pide de nuevo sin el nivel de razonamiento si el modelo lo rechaza: el
 * modelo se edita a mano en Ajustes y no todos aceptan ese campo.
 */
async function pedirConRazonamiento(
  config: ConfigProveedor,
  pedir: (nivel: string | undefined) => Promise<Response>,
): Promise<Response> {
  const r = await pedir(config.nivelRazonamiento);
  if (
    !r.ok &&
    r.status === 400 &&
    config.nivelRazonamiento &&
    (await mencionaRazonamiento(r.clone()))
  ) {
    return pedir(undefined);
  }
  return r;
}

async function llamarOpenAI(
  config: ConfigProveedor,
  url: string,
  apiKey: string,
  modelo: string,
  opciones: OpcionesLlamada,
  maxTokens: number,
  timeoutMs: number,
): Promise<RespuestaIA> {
  const r = await pedirConRazonamiento(config, (nivel) =>
    fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(cuerpoOpenAI(modelo, opciones, maxTokens, nivel)),
      signal: AbortSignal.timeout(timeoutMs),
    }),
  );
  if (!r.ok) return await errorDeRespuesta(r, modelo);
  const leida = leerRespuestaOpenAI(await r.json());
  if (!leida.texto && leida.llamadas.length === 0 && leida.truncado) {
    return {
      ok: false,
      error: "El modelo agotó el límite de tokens sin responder",
      reintentable: false,
    };
  }
  return { ok: true, status: r.status, ...leida };
}

async function llamarGemini(
  config: ConfigProveedor,
  url: string,
  apiKey: string,
  modelo: string,
  opciones: OpcionesLlamada,
  maxTokens: number,
  timeoutMs: number,
): Promise<RespuestaIA> {
  const r = await pedirConRazonamiento(config, (nivel) =>
    fetch(`${url}/${modelo}:generateContent`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        ...(opciones.systemPrompt
          ? {
              systemInstruction: {
                parts: [{ text: opciones.systemPrompt }],
              },
            }
          : {}),
        ...(opciones.herramientas
          ? {
              tools: [
                { functionDeclarations: opciones.herramientas.declaraciones },
              ],
              toolConfig: {
                functionCallingConfig: {
                  mode: opciones.herramientas.permitir ? "AUTO" : "NONE",
                },
              },
            }
          : {}),
        contents: opciones.mensajes.map((m) => ({
          role: m.rol === "assistant" ? "model" : "user",
          parts: partesGemini(m),
        })),
        generationConfig: {
          maxOutputTokens: maxTokens,
          ...(nivel ? { thinkingConfig: { thinkingLevel: nivel } } : {}),
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    }),
  );
  if (!r.ok) return await errorDeRespuesta(r, modelo);
  const json = await r.json();
  const candidato = json.candidates?.[0];
  const partes: ParteIA[] = candidato?.content?.parts ?? [];
  const texto = partes
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("");
  const llamadas = partes.flatMap(llamadaDe);
  const cortado = candidato?.finishReason === "MAX_TOKENS";
  if (!texto && llamadas.length === 0 && cortado) {
    return {
      ok: false,
      error: "El modelo agotó el límite de tokens sin responder",
      reintentable: false,
    };
  }
  const uso = json.usageMetadata ?? {};
  return {
    ok: true,
    texto,
    truncado: cortado,
    llamadas,
    partes,
    status: r.status,
    ...(typeof candidato?.finishReason === "string"
      ? { finishReason: candidato.finishReason }
      : {}),
    tokensEntrada: uso.promptTokenCount,
    tokensSalida:
      uso.candidatesTokenCount !== undefined
        ? uso.candidatesTokenCount + (uso.thoughtsTokenCount ?? 0)
        : undefined,
  };
}

function partesGemini(m: MensajeIA): ParteIA[] {
  if (m.partes) return m.partes;
  if (m.resultados) {
    return m.resultados.map((r) => ({
      functionResponse: {
        ...(r.id ? { id: r.id } : {}),
        name: r.nombre,
        response: r.respuesta,
      },
    }));
  }
  if (m.imagen) {
    return [
      { inline_data: { mime_type: m.imagen.mimeType, data: m.imagen.base64 } },
      { text: m.contenido },
    ];
  }
  return [{ text: m.contenido }];
}

function llamadaDe(parte: ParteIA): LlamadaHerramienta[] {
  const llamada = parte.functionCall as
    | { id?: unknown; name?: unknown; args?: unknown }
    | undefined;
  if (!llamada || typeof llamada.name !== "string") return [];
  return [
    {
      ...(typeof llamada.id === "string" ? { id: llamada.id } : {}),
      nombre: llamada.name,
      args:
        llamada.args && typeof llamada.args === "object"
          ? (llamada.args as Record<string, unknown>)
          : {},
    },
  ];
}

async function errorDeRespuesta(
  r: Response,
  modelo: string,
): Promise<{ ok: false; error: string; reintentable: boolean; status: number }> {
  return { ...(await motivoDeRespuesta(r, modelo)), status: r.status };
}

async function motivoDeRespuesta(
  r: Response,
  modelo: string,
): Promise<{ ok: false; error: string; reintentable: boolean }> {
  if (r.status === 401 || r.status === 403) {
    return { ok: false, error: "La API key no es válida", reintentable: false };
  }
  if (r.status >= 500) {
    const detalle = await motivoDelCuerpo(r);
    return {
      ok: false,
      error: detalle
        ? `El proveedor está caído o saturado (HTTP ${r.status}): ${detalle}`
        : `El proveedor está caído o con problemas (HTTP ${r.status})`,
      reintentable: true,
    };
  }
  if (r.status === 429) {
    const facturacion = await codigoDeFacturacion(r.clone());
    if (facturacion) {
      return {
        ok: false,
        error: `El proveedor cortó por saldo o por un límite de gasto de la cuenta (${facturacion}). Cargá créditos o revisá el límite en su consola.`,
        reintentable: false,
      };
    }
    const detalle = await detalleDeCuota(r);
    return {
      ok: false,
      error: detalle
        ? `Límite de uso alcanzado en el proveedor (${detalle})`
        : "Límite de uso alcanzado en el proveedor",
      reintentable: false,
    };
  }
  if (r.status === 404) {
    return {
      ok: false,
      error: `El proveedor no reconoce el modelo "${modelo}". Revisá el modelo en Ajustes.`,
      reintentable: false,
    };
  }
  const detalle = await motivoDelCuerpo(r);
  return {
    ok: false,
    error: detalle
      ? `El proveedor rechazó la consulta: ${detalle}`
      : `El proveedor rechazó la consulta (HTTP ${r.status})`,
    reintentable: false,
  };
}

async function motivoDelCuerpo(r: Response): Promise<string | null> {
  try {
    const json = await r.json();
    const msg = json?.error?.message ?? json?.message;
    if (typeof msg !== "string" || !msg.trim()) return null;
    const limpio = msg.trim().replace(/\s+/g, " ");
    return limpio.length > 400 ? `${limpio.slice(0, 400)}…` : limpio;
  } catch {
    return null;
  }
}

/**
 * Qué cuota agotó un 429 de Gemini, leída de `error.details`: el id de la
 * cuota (dice si es por minuto o por día, y si es por modelo), su límite y
 * cuándo reintentar.
 */
async function detalleDeCuota(r: Response): Promise<string | null> {
  try {
    const json = await r.json();
    const detalles: Record<string, unknown>[] = Array.isArray(json?.error?.details)
      ? json.error.details
      : [];
    const violaciones = detalles.flatMap((d) =>
      Array.isArray(d.violations) ? (d.violations as Record<string, unknown>[]) : [],
    );
    const violacion = violaciones.find((v) => typeof v.quotaId === "string");
    const reintento = detalles
      .map((d) => d.retryDelay)
      .find((x): x is string => typeof x === "string");
    const partes: string[] = [];
    if (violacion) {
      partes.push(
        `${violacion.quotaId}${violacion.quotaValue ? `, límite ${violacion.quotaValue}` : ""}`,
      );
    }
    if (reintento) partes.push(`reintentá en ${reintento}`);
    return partes.length > 0 ? partes.join("; ") : null;
  } catch {
    return null;
  }
}

/**
 * El código de un 429 de OpenAI que no es por ritmo sino por plata: saldo
 * prepago agotado o un tope de gasto. Reintentar no lo arregla.
 */
async function codigoDeFacturacion(r: Response): Promise<string | null> {
  try {
    const json = await r.json();
    const codigo = json?.error?.code;
    const tipo = json?.error?.type;
    if (typeof codigo === "string" && /credit|quota|spend_limit|usage_limit/.test(codigo)) {
      return codigo;
    }
    return tipo === "insufficient_quota" ? tipo : null;
  } catch {
    return null;
  }
}

async function mencionaRazonamiento(r: Response): Promise<boolean> {
  try {
    const json = await r.json();
    const msg = String(json?.error?.message ?? "");
    return /thinking|reasoning/i.test(msg);
  } catch {
    return false;
  }
}
