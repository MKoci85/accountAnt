import type {
  LlamadaHerramienta,
  MensajeIA,
  OpcionesLlamada,
  ParteIA,
} from "@/lib/ia-cliente";

/**
 * Los mensajes en el formato de `input` de la Responses API. El turno del
 * modelo se reenvía con sus ítems originales (razonamiento cifrado incluido:
 * con `store: false` es la única forma de que lo vuelva a ver), y los
 * resultados de herramientas van como `function_call_output`.
 */
function entradaOpenAI(mensajes: MensajeIA[]): ParteIA[] {
  return mensajes.flatMap((m): ParteIA[] => {
    if (m.partes) return m.partes;
    if (m.resultados) {
      return m.resultados.map((r) => ({
        type: "function_call_output",
        call_id: r.id ?? "",
        output: JSON.stringify(r.respuesta),
      }));
    }
    if (m.imagen) {
      return [
        {
          role: "user",
          content: [
            {
              type: "input_image",
              image_url: `data:${m.imagen.mimeType};base64,${m.imagen.base64}`,
              detail: "high",
            },
            { type: "input_text", text: m.contenido },
          ],
        },
      ];
    }
    return [{ role: m.rol, content: m.contenido }];
  });
}

/**
 * Cuerpo del pedido a `POST /v1/responses`. Las declaraciones de herramientas
 * se mandan siempre, y con `permitir: false` se fuerza `tool_choice: "none"`:
 * así el prefijo del pedido no cambia entre vueltas.
 * @param nivel esfuerzo de razonamiento; sin esto no se manda `reasoning`.
 */
export function cuerpoOpenAI(
  modelo: string,
  opciones: OpcionesLlamada,
  maxTokens: number,
  nivel: string | undefined,
): Record<string, unknown> {
  return {
    model: modelo,
    store: false,
    include: ["reasoning.encrypted_content"],
    ...(opciones.systemPrompt ? { instructions: opciones.systemPrompt } : {}),
    input: entradaOpenAI(opciones.mensajes),
    max_output_tokens: maxTokens,
    ...(nivel ? { reasoning: { effort: nivel } } : {}),
    ...(opciones.herramientas
      ? {
          tools: opciones.herramientas.declaraciones.map((d) => ({
            type: "function",
            name: d.name,
            description: d.description,
            parameters: d.parameters,
            strict: false,
          })),
          tool_choice: opciones.herramientas.permitir ? "auto" : "none",
        }
      : {}),
  };
}

export type RespuestaOpenAILeida = {
  texto: string;
  llamadas: LlamadaHerramienta[];
  partes: ParteIA[];
  truncado: boolean;
  finishReason?: string;
  tokensEntrada?: number;
  tokensSalida?: number;
};

function argumentosDe(crudo: unknown): Record<string, unknown> {
  if (typeof crudo !== "string") return {};
  try {
    const json = JSON.parse(crudo);
    return json && typeof json === "object" && !Array.isArray(json) ? json : {};
  } catch {
    return {};
  }
}

/**
 * Por qué terminó una respuesta, para el registro del asistente: el motivo de
 * una incompleta (`max_output_tokens`, `content_filter`), `failed` con el
 * código de error, `refusal` si el modelo se negó, `empty` si dijo que terminó
 * sin texto ni herramientas, o el `status` tal cual. Del error sólo se toma el
 * código, no el mensaje.
 */
function motivoDeFin(
  cuerpo: Record<string, unknown>,
  rechazo: boolean,
  vacia: boolean,
): string | undefined {
  const estado = typeof cuerpo.status === "string" ? cuerpo.status : undefined;
  if (estado === "incomplete") {
    const motivo = (cuerpo.incomplete_details as { reason?: unknown } | null)?.reason;
    return typeof motivo === "string" ? motivo : estado;
  }
  if (estado === "failed") {
    const codigo = (cuerpo.error as { code?: unknown } | null)?.code;
    return typeof codigo === "string" ? `failed:${codigo}` : estado;
  }
  if (rechazo) return "refusal";
  if (estado === "completed" && vacia) return "empty";
  return estado;
}

/**
 * Lee la respuesta de `POST /v1/responses`. Unos argumentos que no son JSON
 * válido llegan como `{}`: la validación de la herramienta le devuelve el
 * error al modelo en vez de cortar el turno.
 * @param json cuerpo de la respuesta.
 * @returns el texto, las herramientas pedidas y los ítems para reenviar.
 */
export function leerRespuestaOpenAI(json: unknown): RespuestaOpenAILeida {
  const cuerpo = (json && typeof json === "object" ? json : {}) as Record<
    string,
    unknown
  >;
  const partes: ParteIA[] = Array.isArray(cuerpo.output)
    ? (cuerpo.output as unknown[]).filter(
        (i): i is ParteIA => !!i && typeof i === "object",
      )
    : [];

  const contenidos = partes
    .filter((p) => p.type === "message" && Array.isArray(p.content))
    .flatMap((p) => p.content as unknown[]);
  const texto = contenidos
    .map((c) => {
      const contenido = c as { type?: unknown; text?: unknown };
      return contenido?.type === "output_text" && typeof contenido.text === "string"
        ? contenido.text
        : "";
    })
    .join("");

  const llamadas = partes.flatMap((p): LlamadaHerramienta[] =>
    p.type === "function_call" && typeof p.name === "string"
      ? [
          {
            ...(typeof p.call_id === "string" ? { id: p.call_id } : {}),
            nombre: p.name,
            args: argumentosDe(p.arguments),
          },
        ]
      : [],
  );

  const rechazo = contenidos.some(
    (c) => (c as { type?: unknown } | null)?.type === "refusal",
  );
  const finishReason = motivoDeFin(cuerpo, rechazo, !texto && llamadas.length === 0);
  const truncado = finishReason === "max_output_tokens";
  const uso = (cuerpo.usage ?? {}) as {
    input_tokens?: unknown;
    output_tokens?: unknown;
  };

  return {
    texto,
    llamadas,
    partes,
    truncado,
    ...(finishReason ? { finishReason } : {}),
    ...(typeof uso.input_tokens === "number" ? { tokensEntrada: uso.input_tokens } : {}),
    ...(typeof uso.output_tokens === "number" ? { tokensSalida: uso.output_tokens } : {}),
  };
}
