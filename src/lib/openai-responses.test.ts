import { describe, expect, it } from "vitest";
import { cuerpoOpenAI, leerRespuestaOpenAI } from "@/lib/openai-responses";

describe("leerRespuestaOpenAI", () => {
  it("junta el texto de los mensajes y las herramientas pedidas, con su call_id", () => {
    const r = leerRespuestaOpenAI({
      status: "completed",
      output: [
        { type: "reasoning", id: "rs_1", encrypted_content: "x" },
        {
          type: "function_call",
          id: "fc_1",
          call_id: "call_1",
          name: "buscar",
          arguments: '{"texto":"leche"}',
        },
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Hola" }],
        },
      ],
      usage: { input_tokens: 100, output_tokens: 20 },
    });
    expect(r.texto).toBe("Hola");
    expect(r.llamadas).toEqual([
      { id: "call_1", nombre: "buscar", args: { texto: "leche" } },
    ]);
    expect(r.partes).toHaveLength(3);
    expect(r.truncado).toBe(false);
    expect(r.tokensEntrada).toBe(100);
    expect(r.tokensSalida).toBe(20);
  });

  it("no corta el turno si los argumentos no son JSON válido", () => {
    const r = leerRespuestaOpenAI({
      output: [
        { type: "function_call", call_id: "c", name: "buscar", arguments: "{roto" },
      ],
    });
    expect(r.llamadas).toEqual([{ id: "c", nombre: "buscar", args: {} }]);
  });

  it("marca como cortada la respuesta que se quedó sin tokens", () => {
    const r = leerRespuestaOpenAI({
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
      output: [],
    });
    expect(r.truncado).toBe(true);
    expect(r.finishReason).toBe("max_output_tokens");
  });

  it("distingue por qué terminó sin cortar el turno ante un formato inesperado", () => {
    const motivo = (cuerpo: unknown) => leerRespuestaOpenAI(cuerpo).finishReason;
    expect(
      motivo({ status: "incomplete", incomplete_details: { reason: "content_filter" } }),
    ).toBe("content_filter");
    expect(motivo({ status: "incomplete", incomplete_details: null })).toBe("incomplete");
    expect(
      motivo({ status: "failed", error: { code: "server_error", message: "x" } }),
    ).toBe("failed:server_error");
    expect(motivo({ status: "failed", error: null })).toBe("failed");
    expect(
      motivo({
        status: "completed",
        output: [
          { type: "message", content: [{ type: "refusal", refusal: "No puedo" }] },
        ],
      }),
    ).toBe("refusal");
    expect(motivo({ status: "completed", output: [] })).toBe("empty");
    expect(motivo({ status: "queued" })).toBe("queued");
    expect(motivo(null)).toBeUndefined();
    expect(
      leerRespuestaOpenAI({ status: "incomplete", incomplete_details: { reason: "content_filter" } })
        .truncado,
    ).toBe(false);
  });
});

describe("cuerpoOpenAI", () => {
  it("reenvía el turno del modelo tal cual y le contesta cada herramienta por su call_id", () => {
    const partes = [
      { type: "reasoning", id: "rs_1", encrypted_content: "x" },
      { type: "function_call", call_id: "call_1", name: "buscar", arguments: "{}" },
    ];
    const cuerpo = cuerpoOpenAI(
      "gpt-6-luna",
      {
        mensajes: [
          { rol: "user", contenido: "¿Dónde compro leche?" },
          { rol: "assistant", contenido: "", partes },
          {
            rol: "user",
            contenido: "",
            resultados: [{ id: "call_1", nombre: "buscar", respuesta: { hoy: "x" } }],
          },
        ],
      },
      1000,
      "low",
    );
    expect(cuerpo.store).toBe(false);
    expect(cuerpo.input).toEqual([
      { role: "user", content: "¿Dónde compro leche?" },
      ...partes,
      { type: "function_call_output", call_id: "call_1", output: '{"hoy":"x"}' },
    ]);
  });

  it("manda las herramientas aunque no se permitan, con tool_choice none", () => {
    const cuerpo = cuerpoOpenAI(
      "gpt-6-luna",
      {
        mensajes: [{ rol: "user", contenido: "hola" }],
        herramientas: {
          declaraciones: [{ name: "buscar", description: "d", parameters: {} }],
          permitir: false,
        },
      },
      1000,
      undefined,
    );
    expect(cuerpo.tool_choice).toBe("none");
    expect(cuerpo.tools).toHaveLength(1);
    expect(cuerpo.reasoning).toBeUndefined();
  });
});
