# Changelog

Los cambios de cada versión de AccountAnt. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones, [SemVer](https://semver.org/lang/es/).

## [0.1.2] - Sin publicar

### Corregido

- **Estado de cuenta: ya no se puede importar un monto negativo o con más de dos decimales.** El monto en pesos de una compra sin cotización aceptaba `-500` o `125,456`, y se guardaba como total del gasto. Ahora el campo lo marca como inválido, la línea queda afuera, y si igual llega al servidor la importación se rechaza con un mensaje.
- **Estado de cuenta: una línea ya no le saca a otra el único gasto con el que podía cruzar.** Con dos líneas parecidas el mismo día, la primera tomaba el gasto de importe más cercano aunque tuviera otro posible, y la segunda quedaba como posible duplicado para decidir a mano. Ahora se cruzan todas las que se puedan, con el mismo orden de prioridad: fecha exacta y mismo comercio primero.
- **Buscar sin distinguir mayúsculas también con tildes y eñes.** Al cargar un ítem del catálogo por su nombre o su alias, al dar de alta un proveedor de CFE y en el buscador de ítems del catálogo, "CAFÉ" y "café" no se reconocían como lo mismo: podía crearse un ítem o un proveedor repetido, o no aparecer en la búsqueda.

### Cambiado

- **Ajustes → OpenAI: "Actualizar modelos" sugiere también los modelos con retiro anunciado para más adelante**, que todavía responden. Sólo se dejan de sugerir los que ya se retiraron.
- **Registro del asistente con OpenAI: dice por qué terminó cada respuesta**: cortada por tokens, frenada por el filtro de contenido, fallida (con el código de error), rechazada por el modelo o vacía, en vez de "incomplete" o "completed" para todo.

### Interno

- `esImporteValido` (`lib/formato.ts`), con tests, valida el monto de cada línea a importar en el cliente y en la acción `importarMovimientos`.
- `cruzarExactos` reparte cada pasada con caminos aumentantes (`repartir`), con tests del caso que antes quedaba sin cruzar y de que lo cruzado en una pasada no se reasigna en las siguientes.
- Las comparaciones sin mayúsculas en SQL usan `minusculas()` con el valor pasado a minúsculas en JS, en vez de `lower()` o `LIKE`, que sólo conocen ASCII.

## [0.1.1] - Sin publicar

### Agregado

- **OpenAI vuelve como proveedor de IA, junto a Gemini**, con saldo prepago y pago por uso. Por defecto usa `gpt-6-luna`, el más barato; `gpt-6.1-terra` razona mejor y cuesta unas diez veces más por consulta. Lee fotos de tickets y estados de cuenta, y en el chat usa las mismas herramientas que Gemini.
- **Proveedor activo en Ajustes**: el que lee los tickets, los estados de cuenta y las fotos de la bandeja, y el que se propone al empezar una conversación, también por WhatsApp. Cada proveedor tiene su pestaña con su key, su modelo y sus respaldos.
- **Al crear una conversación** (desde el asistente o desde "Analizar con IA" en `/reportes`) se elige el proveedor además del modelo. `gpt-6-luna` y `gpt-6.1-terra` aparecen sugeridos aunque no se haya actualizado el catálogo.
- **Estado de cuenta: posibles duplicados.** Una línea que se parece mucho a un gasto cargado pero no coincide del todo (mismo comercio con unos pesos de diferencia, una propina, un par de días de corrimiento) ya no se importa sola: se muestra junto al gasto al que se parece, con lo que difiere y un enlace, y hay que elegir "Es ese gasto" (queda vinculada, no se crea nada) o "Es otra compra" antes de poder importar.
- **Reportes: período "Mes anterior"**, del primer al último día del mes pasado, entre "Este mes" y "Últimos 3 meses".
- **Estado de cuenta: fecha de cierre obligatoria.** Si el PDF no la trae (el impreso sin encabezado), la revisión pide ingresarla, con la fecha del último movimiento propuesta, y no deja seguir sin ella. Se valida contra los movimientos del resumen.

### Cambiado

- Si OpenAI corta por falta de saldo o por un límite de gasto, el error lo dice, en vez de "límite de uso alcanzado".
- La lista de conversaciones de "Analizar con IA" muestra el proveedor de cada una.
- El registro del asistente dice "el proveedor contó" los tokens, en vez de "Gemini contó".
- **Pantalla de revisión del estado de cuenta rehecha.** Arriba, un resumen: banco, tarjeta, cierre, período de compras, cuántas líneas ya estaban, cuántas hay que revisar y cuántas se cargan. Reemplaza al aviso "Ya hay N gastos cargados entre…", que contaba todos los gastos del período (efectivo y otras tarjetas incluidos). Los grupos van en el orden en que hay que decidir: posibles duplicados, sin cotización, para cargar, cuotas y ya cargados (plegado). Cada línea ocupa dos renglones legibles también en el celular, ordenadas por fecha.
- En "Ya cargados" cada línea muestra a qué gasto quedó vinculada, con enlace, para poder verificarlo.
- La barra de abajo dice qué va a pasar ("Se cargan 12 gastos por $ …", "2 líneas quedan vinculadas…") y el botón, cuántos gastos crea. Los errores al importar aparecen ahí, junto al botón.
- Mientras se revisa un estado de cuenta, la subida queda en un renglón ("Subir otro PDF").
- La descripción y el monto de cada línea ya no se editan en la revisión (salvo el monto en pesos de una compra sin cotización): se editan en la revisión de cada gasto, justo después de importar.

### Corregido

- **Estado de cuenta: una línea podía quedarse con el gasto de otra.** El cruce tomaba, línea por línea en el orden del PDF, el primer gasto con fecha e importe parecidos, sin mirar el comercio; la línea que sí era ese gasto salía como faltante y se importaba duplicada. Ahora se cruzan todas juntas, primero las coincidencias exactas y del mismo comercio.
- Estado de cuenta sin fecha de cierre: la cuota de una compra en cuotas se importaba con la fecha de la compra, meses atrás, en vez de la del cierre.
- Volver a subir el mismo PDF ya no borra la fecha de cierre ingresada a mano.
- La cuota anual de la tarjeta y su IVA se reconocen como cargos del banco, en vez de ofrecerse como un comercio nuevo (distinto cada mes) en Almacén.

### Privacidad

- Con OpenAI como proveedor, las fotos de tickets, los estados de cuenta (sin número de tarjeta ni datos de contacto) y lo que devuelven las herramientas del chat van a OpenAI. La app pide que no guarde las respuestas (`store: false`); OpenAI no entrena con lo que llega por la API y guarda registros de abuso hasta 30 días.

### Interno

- Los resultados de las herramientas del chat viajan en un formato propio (`MensajeIA.resultados`) y `llamar()` los traduce al de cada proveedor. El pedido y la lectura de la Responses API de OpenAI están en `lib/openai-responses.ts`, con tests.
- Las reglas del cruce de líneas del estado de cuenta con gastos están en `lib/cruce-estado-cuenta.ts` (`cruzarExactos`, `gastoParecido`), con tests, igual que `cierreSugerido` y `problemaConCierre`.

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
