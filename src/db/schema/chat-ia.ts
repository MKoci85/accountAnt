import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

export const CANALES_CHAT = ["web", "whatsapp"] as const;

export const conversacionesIA = sqliteTable(
  "conversaciones_ia",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    titulo: text("titulo").notNull(),
    proveedor: text("proveedor").notNull(),
    modelo: text("modelo").notNull(),
    /**
     * Por dónde se conversa. Elige el prompt: el de WhatsApp agrega cómo
     * formatear allá. No cambia dentro de una conversación, así que todos sus
     * turnos van con las mismas instrucciones.
     */
    canal: text("canal", { enum: CANALES_CHAT }).notNull().default("web"),
    /** El número que abrió la sesión de WhatsApp; nulo en las de la web. */
    numeroWhatsapp: text("numero_whatsapp"),
    creadaEn: text("creada_en").notNull(),
    actualizadaEn: text("actualizada_en").notNull(),
  },
  (table) => [
    index("conversaciones_ia_whatsapp_idx").on(
      table.numeroWhatsapp,
      table.actualizadaEn,
    ),
  ],
);

export const mensajesIA = sqliteTable(
  "mensajes_ia",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    conversacionId: integer("conversacion_id")
      .notNull()
      .references(() => conversacionesIA.id, { onDelete: "cascade" }),
    rol: text("rol", { enum: ["user", "assistant"] }).notNull(),
    contenido: text("contenido").notNull(),
    tokensEstimados: integer("tokens_estimados").notNull(),
    esResumen: integer("es_resumen", { mode: "boolean" })
      .notNull()
      .default(false),
    archivadoEn: text("archivado_en"),
    creadoEn: text("creado_en").notNull(),
  },
  (table) => [
    index("mensajes_ia_conversacion_idx").on(
      table.conversacionId,
      table.archivadoEn,
    ),
  ],
);

/**
 * Un turno del chat: una pregunta del usuario y todo lo que pasó hasta la
 * respuesta o el error. Es un registro para consultar, no parte de la
 * conversación: el modelo nunca lo ve. Un turno fallido queda acá aunque su
 * pregunta se borre de `mensajesIA`.
 */
export const registroChat = sqliteTable(
  "registro_chat",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    conversacionId: integer("conversacion_id")
      .notNull()
      .references(() => conversacionesIA.id, { onDelete: "cascade" }),
    mensajeRespuestaId: integer("mensaje_respuesta_id").references(
      () => mensajesIA.id,
      { onDelete: "set null" },
    ),
    modelo: text("modelo").notNull(),
    /** El modelo que respondió: el de la conversación o un respaldo. Nulo si el turno falló. */
    modeloRespuesta: text("modelo_respuesta"),
    pregunta: text("pregunta").notNull(),
    conAdjunto: integer("con_adjunto", { mode: "boolean" })
      .notNull()
      .default(false),
    inicio: text("inicio").notNull(),
    duracionMs: integer("duracion_ms"),
    resultado: text("resultado", { enum: ["en_curso", "ok", "error"] })
      .notNull()
      .default("en_curso"),
    error: text("error"),
    vueltas: integer("vueltas").notNull().default(0),
    tokensEstimados: integer("tokens_estimados").notNull().default(0),
    tokensEntrada: integer("tokens_entrada"),
    tokensSalida: integer("tokens_salida"),
    /**
     * Los mensajes de la conversación que se mandaron en cada vuelta, como
     * JSON: `{ mensajeId, rol, tokensEstimados, recortado? }` por mensaje del
     * historial (el texto se lee de `mensajesIA`, para no copiarlo en cada
     * turno) y la pregunta del turno con su `contenido`, porque si el turno
     * falla se borra de `mensajesIA`.
     */
    enviado: text("enviado"),
    /** Tokens estimados del prompt del sistema y las declaraciones de herramientas: van en cada vuelta. */
    tokensFijos: integer("tokens_fijos"),
  },
  (table) => [
    index("registro_chat_conversacion_idx").on(table.conversacionId, table.inicio),
    index("registro_chat_inicio_idx").on(table.inicio),
    index("registro_chat_mensaje_idx").on(table.mensajeRespuestaId),
  ],
);

/**
 * Un paso de un turno: una llamada al modelo o una herramienta ejecutada.
 * Guarda sólo lo nuevo de cada vuelta, no el request entero: el historial y
 * el prompt ya están en `mensajesIA` y en el código. Nunca la API key ni la
 * `thoughtSignature`.
 */
export const registroChatPasos = sqliteTable(
  "registro_chat_pasos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    registroId: integer("registro_id")
      .notNull()
      .references(() => registroChat.id, { onDelete: "cascade" }),
    orden: integer("orden").notNull(),
    tipo: text("tipo", { enum: ["modelo", "herramienta"] }).notNull(),
    modelo: text("modelo"),
    duracionMs: integer("duracion_ms").notNull(),
    status: integer("status"),
    finishReason: text("finish_reason"),
    tokensEstimados: integer("tokens_estimados"),
    tokensEntrada: integer("tokens_entrada"),
    tokensSalida: integer("tokens_salida"),
    texto: text("texto"),
    llamadas: text("llamadas"),
    herramienta: text("herramienta"),
    parametros: text("parametros"),
    resultado: text("resultado"),
    error: text("error"),
  },
  (table) => [index("registro_chat_pasos_registro_idx").on(table.registroId, table.orden)],
);

export const usoIA = sqliteTable(
  "uso_ia",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    proveedor: text("proveedor").notNull(),
    modelo: text("modelo").notNull(),
    enMs: integer("en_ms").notNull(),
    tokensEstimados: integer("tokens_estimados").notNull(),
    origen: text("origen", {
      enum: ["chat", "estado-cuenta", "ticket", "test"],
    }).notNull(),
  },
  (table) => [
    index("uso_ia_ventana_idx").on(table.proveedor, table.modelo, table.enMs),
  ],
);

export const reportesAdjuntos = sqliteTable(
  "reportes_adjuntos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    conversacionId: integer("conversacion_id")
      .notNull()
      .references(() => conversacionesIA.id, { onDelete: "cascade" }),
    json: text("json").notNull(),
    etiqueta: text("etiqueta").notNull(),
    filtros: text("filtros").notNull(),
    tokensEstimados: integer("tokens_estimados").notNull(),
    pendiente: integer("pendiente", { mode: "boolean" })
      .notNull()
      .default(false),
    usadoEn: text("usado_en"),
    creadoEn: text("creado_en").notNull(),
  },
  (table) => [
    index("reportes_adjuntos_conversacion_idx").on(
      table.conversacionId,
      table.pendiente,
    ),
  ],
);
