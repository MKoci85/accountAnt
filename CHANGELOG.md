# Changelog

Los cambios de cada versión de AccountAnt. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones, [SemVer](https://semver.org/lang/es/).

## [0.1.0] - 2026-12-15

### Agregado

- **El asistente responde preguntas concretas sin adjuntar un reporte**: "¿dónde sale más barato X?", "¿qué aumentó el mes pasado y por qué?", "¿cuánto pagué de más por X?", "¿cuánto tengo comprometido este mes?". El modelo no toca la base: consulta un conjunto cerrado de herramientas de sólo lectura, que traen los números ya calculados con las mismas reglas que `/reportes`, y los cita.
  - `buscar`: pasa de palabras a ítems, categorías, comercios y líneas en texto libre, sin distinguir tildes ni mayúsculas.
  - `precios_item`: último precio, mínimos con y sin oferta y máximo por comercio, un ranking por unidad (pieza, kg, L), y cuánto se ahorraría por compra y por mes comprando donde es más barato.
  - `variacion_mes`: qué subió o bajó en un mes completo contra el promedio de los 3 anteriores, y por qué: precio, cantidad de compras o unidades por compra, con los tres efectos sumando la diferencia al centavo.
  - `resumen_gasto`: totales, hormiga y sobreprecio de un período, agrupables por categoría, comercio, ítem, mes, semana o día de la semana.
  - `sobreprecio`: lo pagado de más por ítem o por comercio, igual que "Qué estás pagando de más" en `/reportes`.
  - `compras`: las líneas compradas, con sus marcas (hormiga, oferta, sobreprecio, peso desconocido, texto libre).
  - `compromisos`: gastos fijos y cuotas de un mes, incluidos meses futuros.
- **Debajo de cada respuesta se ve qué consultó el asistente.** Una pregunta de seguimiento ("¿y en octubre?") reutiliza esas consultas sin volver a buscar.
- **Registro del asistente** (`/reportes/asistente/registro`): cada turno con sus llamadas al modelo y sus herramientas, los parámetros, lo que devolvió la app, la duración y los tokens, y el motivo de un turno que falló. Se filtra por conversación y por "sólo errores", se llega desde "ver registro" en cada respuesta o error del chat, y se vacía con un botón. Los turnos de más de 30 días se borran solos.
- **Consultas al asistente por WhatsApp**: un mensaje de texto al número que recibe las fotos de tickets es una pregunta al asistente, y la respuesta llega por WhatsApp.
  - Cada número tiene su conversación, que se ve en `/reportes/asistente` marcada como WhatsApp y se puede seguir desde ahí. Después de 2 horas sin mensajes, o al mandar "nueva", empieza otra.
  - Los textos de un mismo número se responden de a uno. Una pregunta que ya se hizo en la misma conversación se ignora: no llega a la IA ni se contesta.
  - Las respuestas son cortas y con el formato de WhatsApp, y si no entran en un mensaje se parten en varios. Mientras el asistente trabaja, el mensaje se marca como leído con el indicador de "escribiendo".
  - Se prende o apaga con "Consultas al asistente" en Ajustes → WhatsApp, que viene prendido. Apagado, un texto recibe el aviso de que sólo se leen fotos y no gasta cuota.

### Cambiado

- **Si un modelo agotó su cuota (429), se pasa al modelo de respaldo**, igual que si está saturado o ya no existe. Gemini define las cuotas por modelo, así que el de respaldo puede tener cuota cuando el principal agotó la suya. Vale para la lectura de tickets y estados de cuenta y para el chat.
- **El chat también usa los modelos de respaldo**, turno por turno: la conversación conserva su modelo y sólo el turno que falla se rehace con el siguiente. La respuesta avisa qué modelo respondió, y el aviso se sigue viendo al reabrir la conversación.
- Un pedido al proveedor se reintenta en el mismo modelo sólo si es el último de la cadena de respaldos; mientras haya otro, se pasa al siguiente sin esperar.
- Las instrucciones del asistente le piden que toda cifra salga de las herramientas o del reporte adjunto, sin hacer cuentas propias.
- Con las consultas prendidas, un audio o un sticker por WhatsApp recibe "Sólo leo fotos de comprobantes y preguntas escritas".

### Privacidad

- **Una pregunta al asistente ahora manda a Gemini datos de gastos aunque no se adjunte un reporte**: lo que devuelven las herramientas que el modelo consulta para responderla (precios, montos, comercios e ítems). Antes esos datos sólo salían si se adjuntaba un reporte a propósito.
- Por WhatsApp, las preguntas y las respuestas del asistente pasan por Meta y quedan en el historial del teléfono. Llevan montos, comercios, ítems y categorías, nunca datos de tarjetas. Ajustes lo avisa junto al interruptor.

### Interno

- La lectura de líneas y las referencias de precio de `/reportes` se mudaron de `app/actions/reportes.ts` a `lib/reportes-server.ts`, para que el chat use la misma fórmula de sobreprecio. `/reportes` muestra los mismos números que antes.
- El turno del chat vive en `lib/chat-turno-server.ts` (`responderPregunta`). Lo llaman la acción del chat web y el webhook de WhatsApp.
- Migraciones `0042` a `0045`: las tablas `registro_chat` y `registro_chat_pasos`, y las columnas `canal` y `numero_whatsapp` en `conversaciones_ia`.
- Documentación al día en `docs/ia.md`, `docs/arquitectura.md`, `docs/bandeja-whatsapp.md`, `docs/modelo-de-datos.md`, `docs/gastos.md`, el README y `CLAUDE.md`.
