# Plan de mejoras de arquitectura

Resultado de revisar `src/` completo (149 archivos, ~33.500 líneas). La base es sólida: convenciones que se respetan (`accion`/`desenvolver`, `DialogFormulario` + `useEnvioDialog`, `ComboboxBusqueda`, `VistaCamara`/`useCamara`), configuración como datos (`PROVEEDORES`, `FORMATOS_PROVEEDOR_CFE`, `AJUSTES`) y reglas de negocio puras y testeadas en `src/lib/`. Los problemas están en **las fronteras entre capas** y en **archivos que crecieron de más**, no en el diseño de cada pieza.

Los pasos están ordenados para que cada uno deje la app funcionando y prepare el siguiente: primero lo que no cambia comportamiento y desbloquea el resto (tipos, helpers), después mover lógica entre capas, después componentes, y al final lo que sí cambia comportamiento.

**Verificación de cada paso:** `npm test` (desde PowerShell: desde Git Bash Vitest falla en todas las suites por la ruta `/f/...`), `npm run lint`, `npx tsc --noEmit`, y recorrer a mano los flujos que toca el paso con `npm run dev`.

---

## Paso 0 — Limpieza rápida

Cosas sueltas, sin riesgo, que conviene sacar antes de mover código.

- **Borrar `borrarSecretoWhatsapp`** (`src/app/actions/whatsapp.ts`): nadie la usa, y es una escritura exportada desde un `"use server"` sin `accion`, o sea un endpoint sin dueño.
- **Mover `shadcn` a `devDependencies`**: es la CLI que copia componentes, no se usa en runtime.
- **Sacar los comentarios `//`** (112 líneas en 21 archivos). Lo que valga la pena conservar pasa a JSDoc de la función o a la documentación; el resto se borra.
- **Decidir `registrarAliasTicket` / `borrarAliasTicket`**: son escrituras llamadas desde el cliente sin `accion`. Si es a propósito (fire-and-forget), dejarlo escrito como excepción a la regla; si no, envolverlas.

**Hecho cuando:** `grep -rnE "^\s*//" src` no devuelve nada fuera de tests, y no queda ningún export de `"use server"` sin uso.

**Estado: hecho.** Los alias se envolvieron con `accion`: siguen siendo fire-and-forget (el formulario no espera el resultado), y la regla "toda escritura llamada desde el cliente pasa por `accion`" queda sin excepciones. También se sacaron los comentarios al final de línea y el `{/* */}` de JSX, que el `grep` del criterio no ve.

---

## Paso 1 — Tipos de dominio en un solo lugar

Hoy hay tipos de dominio definidos dentro de componentes, y `lib/` y `app/actions/` los importan desde ahí: la dependencia apunta al revés.

- `ItemCatalogoConCategoria` vive en `components/nuevo-item-dialog.tsx` y lo importan 9 archivos, actions y lib incluidos.
- `LineaDesdeTicket` vive en `components/escaner-comprobante.tsx` y lo importan `lib/lineas-gasto.ts` y `actions/entrantes.ts`. Es casi idéntico a `ItemTicket` de `actions/cfe.ts`: unificarlos (uno extiende al otro con `bloqueada`/`esHormiga`).
- `type Categoria = typeof categorias.$inferSelect` está redeclarado 12 veces, `Emisor` 9, `ProveedorCfe` 4, `Entrante` 2.

**Qué hacer:** crear `src/db/tipos.ts` con los `$inferSelect` de uso común y los tipos compuestos de dominio (`ItemCatalogoConCategoria`, la línea de ticket). Reemplazar todas las redeclaraciones e imports.

**Regla que queda:** `lib/` nunca importa de `components/` ni de `app/`.

**Hecho cuando:** `grep -rn "from \"@/components\|from \"@/app" src/lib` sólo devuelve tests (o nada), y no queda ningún `type X = typeof y.$inferSelect` fuera de `src/db/tipos.ts`.

**Estado: hecho en lo que es de tipos.** También se movieron `GastoDetalle` (lo importaba `lib/lineas-gasto.ts` desde `actions/gastos.ts`) con `CompraEnCuotasDetalle`/`CuotaDeCompraDetalle`, y `OrigenUsoIA`. El `grep` todavía devuelve los imports de `lib/entrantes-recepcion.ts` a `guardarGasto`, `consultarCFE` e `interpretarLinkCfeConIA`: son funciones, no tipos, y se resuelven en el paso 3 (problema B). Quedan inline, a propósito, los `$inferSelect` de tablas que se usan en un solo lugar (`estadosCuenta`, `movimientosEstadoCuenta`, `comprasEnCuotas`, `cuotasCompra`): no son redeclaraciones.

---

## Paso 2 — Helpers compartidos

Antes de partir archivos grandes, juntar lo que está copiado en varios, para que la división no lo multiplique.

- **Fechas → `src/lib/fechas.ts`**, con una sola convención (fechas ISO tratadas al mediodía UTC, como ya hace la mayoría):
  - `diasEntre` está tres veces (`lib/cuotas.ts`, `lib/compras-cuotas-server.ts`, `lib/entrantes.ts`).
  - `sumarDias` (`actions/estado-cuenta.ts`) y `restarDias` (`lib/bcu.ts`) son la misma función.
  - `fechaLimiteVentanaPrecio` (`lib/precios-referencia.ts`) usa otra convención: parsea en UTC y resta meses en hora local, así que un fin de mes se corre (30/06 − 4 meses da 2026-03-02 en vez de 28/02). Al pasarla a la convención única, agregar un test: es aritmética que decide qué compras cuentan como referencia.
  - `aISO`/`hoyISO`/`mesEnCurso` pueden quedarse en `lib/formato.ts` o mudarse acá; lo importante es que no haya dos lugares que calculen lo mismo.
- **Redondeo a centavos → `redondearCentavos`** en un solo lugar: hoy están `redondear` (`lib/cuotas.ts`), `redondearMonto` (`actions/reportes.ts`) y tres `Math.round(x * 100) / 100` sueltos en `lib/cfe.ts` y `actions/cfe.ts`.
- **Mensajes de error → `mensajeDe(e, porDefecto)`** en `lib/resultado.ts`: el patrón `e instanceof Error ? e.message : "..."` aparece 47 veces en 22 archivos. Además `actions/catalogos.ts` tiene su propio `mensajeError` que detecta duplicados buscando `"UNIQUE"` en el texto: reemplazarlo por `mensajeDeError` de `lib/acciones-server.ts`, que ya traduce los errores de SQLite por código.
- **Revalidación por dominio**: `revalidatePath("/gastos")` + `revalidatePath("/")` se repite 7 veces en `actions/gastos.ts`. Sólo catálogos tiene `revalidarCatalogos()`. Crear el equivalente por dominio (`revalidarGastos`, `revalidarBandeja`, …) para que agregar una página que muestra gastos sea un cambio en un lugar.

**Hecho cuando:** cada uno de esos helpers existe una sola vez y no quedan copias.

**Estado: hecho.** `lib/fechas.ts` (`diasEntre`, `sumarDias`, `sumarMeses`), `redondearCentavos` en `lib/formato.ts`, `mensajeDe` en `lib/resultado.ts` y `lib/revalidacion.ts` (`revalidarGastos`, `revalidarCatalogos`, `revalidarBandeja`). Diferencias con lo escrito arriba:
- El redondeo absorbió también los ~25 `Number(x.toFixed(2))`, no sólo los `Math.round`; queda el criterio de `toFixed`, que redondea un negativo igual que su positivo.
- `mensajeError` de catálogos no se reemplazó por `mensajeDeError` (perdía el nombre en "Ya existe una categoría llamada X"): pasó a `esRepetido(e)` en `acciones-server.ts`, que mira el código de SQLite. Igual en `guardarGasto`. Los dos `includes("UNIQUE")` nunca funcionaban — Drizzle envuelve el error y su mensaje es la consulta, no el motivo —, así que esos mensajes específicos recién ahora aparecen.
- `fechaLimiteVentanaPrecio` también se corría un día con el día 1 del mes (01/05 − 4 meses daba 31/12), no sólo a fin de mes; los dos casos tienen test.

---

## Paso 3 — Lógica de dominio fuera de las actions

Es el cambio más importante. Resuelve dos problemas a la vez.

**Problema A: funciones internas expuestas al navegador.** Todo lo que se exporta de un `"use server"` es un endpoint, y hoy hay funciones pensadas sólo para el servidor que quedan llamables sin `accion` ni validación:

| Función | Archivo | Por qué importa |
|---|---|---|
| `guardarGasto` | `actions/gastos.ts` | Escribe un gasto salteándose el bloqueo por mes de `crearGasto` y la revalidación |
| `crearEmisorPorRuc` | `actions/catalogos.ts` | Escritura |
| `interpretarTicketConIA`, `interpretarEstadoCuentaConIA` | `actions/ia.ts` | Gastan cuota de IA |
| `resolverItemContraCatalogo` | `actions/cfe.ts` | Interna del flujo de QR |
| `obtenerEmisorPorRuc`, `obtenerEmisorConProveedor`, `buscarItemPorNombreExacto`, `sugerirCategoriaPorTexto`, `listarProveedoresParaProbar` | `actions/catalogos.ts` | Lecturas internas, no las usa ningún componente |

**Problema B: ciclos de imports.** `lib/entrantes-recepcion.ts` importa `guardarGasto`, `consultarCFE` e `interpretarLinkCfeConIA` desde `app/actions/`. La separación entre `entrantes-server.ts` y `entrantes-recepcion.ts` se hizo para romper un ciclo que existe sólo porque `guardarGasto` vive en una action.

**Capas objetivo:**

```
src/db/                 schema + tipos
src/lib/*.ts            puro: parsers, reglas, cálculos (testeable sin DB)
src/lib/*-server.ts     dominio con DB/red/disco; empieza con `import "server-only"`
src/app/actions/*.ts    fino: accion(...), validar la entrada, llamar al dominio, revalidar
src/components/         UI; llama sólo a actions
```

Cuotas, bandeja, WhatsApp y configuración ya siguen esto (`compras-cuotas-server.ts`, `entrantes-server.ts`, `whatsapp-server.ts`, `config-server.ts`). Faltan:

1. **Gastos** → `lib/gastos-server.ts`: `guardarGasto`, `conSobreprecioDetectado`, referencias de precio, `obtenerHormigaHeredada`, `listarGastosConDetalle`.
2. **Catálogo** → `lib/catalogo-server.ts` (o uno por entidad): búsqueda por nombre/alias, sugerencia de categoría, emisores por RUC, verificaciones de nombre y RUC libres.
3. **CFE** → `lib/cfe-server.ts`: la orquestación de `consultarCFE` (validar, emisor, detalle, conversión de moneda). La action `consultarCFE` queda como envoltorio.
   - Acá se corrige la duplicación que entró con "probar proveedores sin mapeo": `nombreLibre` en `actions/cfe.ts` copia `verificarNombreLibre`, y `completarEmisor` escribe en `emisores` por fuera del módulo de catálogo. Las dos pasan a usar el dominio de catálogo.
4. **IA** → las lecturas `interpretar*ConIA` pasan a `lib/ia-server.ts`; en actions queda sólo lo que llama un componente.
5. **Estado de cuenta** → cotejo, registro y borrador a `lib/estado-cuenta-server.ts`.

Con esto, `entrantes-recepcion.ts` deja de importar actions y se puede reevaluar si la división en dos archivos sigue haciendo falta.

Verificar si Next 16 resuelve `import "server-only"` sin instalar el paquete; si no, `npm i server-only`.

**Hecho cuando:** ningún archivo de `src/lib/` importa de `@/app/actions`, cada export de un `"use server"` tiene un llamador en `src/components/` o `src/app/**/page.tsx`, y los flujos de QR, bandeja (subida y WhatsApp), estado de cuenta y gasto fijo funcionan igual que antes.

**Estado: hecho en código; falta probar a mano los flujos que escriben.** Módulos nuevos: `gastos-server`, `catalogo-server`, `cfe-server`, `ia-server`, `estado-cuenta-server` (que absorbió `estados-cuenta-server.ts`, el disco de los PDFs: dos archivos casi homónimos confundían). Lo que quedó distinto de lo escrito arriba:
- El criterio del llamador se amplió a layouts y route handlers.
- `obtenerOCrearEmisorGenerico` era una escritura llamada desde el formulario sin `accion` (se le pasó al paso 0): ahora va envuelta, y el botón muestra el error si falla.
- `importarMovimientos` también se mudó entero al dominio; en la action queda el envoltorio con `accion` y la revalidación.
- `entrantes-server` / `entrantes-recepcion` siguen separados: el ciclo ya no existe, pero juntos pasarían las 600 líneas del paso 4 y son dos responsabilidades (guardar y recibir).
- `server-only` no se instaló: Next lo resuelve solo, y `vitest.config.mts` lo aliasa a la copia vacía de Next.
- Para el paso 4: `lib/estado-cuenta-server.ts` quedó en ~1150 líneas (la action bajó a ~220), así que el que hay que partir es el del dominio.

---

## Paso 4 — Partir los módulos grandes de servidor

Con la lógica ya en su capa, dividir por responsabilidad.

- **`lib/cfe.ts` (1096 líneas)** → `lib/cfe/`:
  - `qr.ts` — `parsearQR`, `fechaISODesdeQR`, `montoDesdeQR`, `detalleCorrespondeAlQR`.
  - `dgi.ts` — `validarConDgi`.
  - `procesadores/scanntech.ts`, `taface.ts`, `ucfe.ts`, `facturalista.ts`, `ijserv.ts`, `odoo.ts` — cada uno con su consulta y su parser.
  - `procesadores/index.ts` — `consultarProcesador` y el `switch` por formato.
  - Separar en cada procesador el parser (puro) del fetch (usa `pedir`, que lee `cfeTimeoutMs` de la DB). Con eso los tests de parsers no necesitan el `vi.mock("@/db")` de `cfe.test.ts`, y los tests se parten igual que los archivos.
- **`actions/catalogos.ts` (1116 líneas, 4 dominios)** → `actions/categorias.ts`, `actions/items-catalogo.ts`, `actions/proveedores-cfe.ts`, `actions/emisores.ts`.
- **`actions/estado-cuenta.ts` (1294 líneas)**: después del paso 3 debería quedar en las actions de entrada (`analizar*`, `importarMovimientos`, registro); si sigue grande, separar registro de importación.

**Hecho cuando:** ningún archivo de `src/lib/` ni de `src/app/actions/` supera ~600 líneas, y los tests pasan sin cambios de expectativa (sólo de ruta de import).

**Estado: hecho en código; falta probar a mano los flujos.** El más grande que queda es `lib/cotejo-estado-cuenta-server.ts` (612). Los tests son los mismos 258, partidos en 7 archivos bajo `lib/cfe/`. Diferencias con lo escrito arriba:
- `lib/cfe/`: además de `qr.ts`, `dgi.ts` y `procesadores/`, hay `comprobante.ts` (tipos, `parsearNombreItem`, los parsers de montos, `textoDePdf`, `lineasDeTexto`, `monedaDesdeTexto` — el ex `mapearMonedaUcfe`, que usaban cuatro procesadores) y `pedir-server.ts`. En vez de separar parser y fetch en dos archivos por procesador, cada procesador recibe `pedir` por parámetro: el archivo queda puro y su test no toca la DB. `parsearComprobanteHtml` pasó a llamarse `parsearComprobanteScanntech`.
- El `vi.mock("@/db")` desapareció, y también el alias de `server-only` en `vitest.config.mts`: ningún test llega ya a un módulo de servidor, y sin el alias uno que llegara fallaría al importar en vez de abrir la base.
- `actions/catalogos.ts` → `categorias.ts`, `items-catalogo.ts`, `proveedores-cfe.ts`, `emisores.ts`.
- `lib/estado-cuenta-server.ts` → él mismo (lectura del PDF, registro, borrador y PDFs en disco), `cotejo-estado-cuenta-server.ts` e `importacion-estado-cuenta-server.ts`.
- También superaban el límite `actions/chat-ia.ts` (798) y `actions/gastos.ts` (683): los adjuntos del chat pasaron a `actions/adjuntos-chat.ts` + `lib/adjuntos-chat-server.ts` (lo que comparten las dos actions no puede exportarse de un `"use server"`), y las referencias, el historial y marcar oferta a `actions/precios.ts`.
- `FiltrosReporte` se mudó a `db/tipos.ts`: lo necesitaba `lib/adjuntos-chat-server.ts`, y `lib/` no importa de `app/`.

---

## Paso 5 — Hooks y componentes reutilizables

UI que hoy está copiada.

1. **`useBusquedaRemota(query, buscar, { suspendido })`** en `src/hooks/`: el combo `useDebounced` + `let cancelado` + `.then(...)` está 5 veces (`nuevo-gasto-form.tsx` ×2, `gasto-fijo-dialog.tsx`, `buscador-item.tsx`, más la carga de referencias). Ninguna tiene `catch`: un error de red termina en un rechazo no manejado. El hook lo resuelve una vez y devuelve `{ resultados, error }`.
2. **`SelectorComercio`**: buscar comercio + "+ Crear comercio" + suspender la búsqueda al elegir está idéntico en `nuevo-gasto-form.tsx` y `gasto-fijo-dialog.tsx`. Se arma sobre `ComboboxBusqueda` + `useBusquedaRemota`. (`ComercioDeLinea` de estado de cuenta filtra una lista local, no busca en el servidor: evaluar si encaja o queda aparte.)
3. **`DialogoPorGrupos`**: el marco de "Grupo n de m" con paginador, título, descripción y estado vacío está copiado entre `gastos-combinables-dialog.tsx` e `items-similares-dialog.tsx`. Recibe `grupos`, `titulo`, `descripcion`, `vacio` y un `render(grupo)`.
4. **`CamposProveedorCfe`**: el escáner (`escaner-comprobante.tsx`) rearma a mano el formulario de `ProveedorCfeDialog` (selector de procesadores conocidos, precarga de URL, nombre). Extraer los campos a un componente y usarlo en los dos; de paso el escáner gana el check "Probar con comercios sin proveedor", que hoy no tiene.

**Hecho cuando:** no queda ningún `let cancelado = false` fuera de los hooks, y los dos diálogos de duplicados y los dos selectores de comercio usan el componente compartido.

**Estado: hecho en código; falta probar a mano los flujos.** `hooks/use-pedido.ts` (`usePedido(clave, pedir, alResolver?)`) y `hooks/use-busqueda-remota.ts` encima; `components/selector-comercio.tsx`, `dialogo-por-grupos.tsx` y `campos-proveedor-cfe.tsx`. Diferencias con lo escrito arriba:
- La primitiva es `usePedido`, no `useBusquedaRemota`: la carga de referencias, la hormiga heredada y el historial de precios no son búsquedas pero tenían el mismo `let cancelado` sin `catch`. `pedir` y `alResolver` se leen con `useEffectEvent`, así que una lambda nueva por render no vuelve a disparar el pedido; lo único que lo dispara es la clave (o `recargar`, que usa el historial después de marcar una oferta).
- Los errores ahora se ven: debajo de cada buscador y, si fallan las referencias de precio, un aviso en el encabezado de ítems (el sobreprecio se calcula en el cliente y sin referencias se guardaría sin marcar). La hormiga heredada falla en silencio: es una sugerencia.
- El error de "+ Crear comercio" del gasto fijo pasó de abajo del diálogo a abajo del buscador.
- `ComercioDeLinea` quedó aparte: filtra una lista local y un comercio nuevo no se crea hasta importar.
- El escáner ganó el check "Probar con comercios sin proveedor" y también el campo de formato y el nombre siempre visible. Como `guardarProveedorEmisor` pasa por `obtenerOCrearProveedorCfe`, que devuelve el proveedor existente sin tocarlo, el check no hacía nada con uno ya cargado: ahora, si se pide y el formato lo soporta, se le activa (nunca se desactiva por esa vía).

---

## Paso 6 — Partir los componentes grandes

Con las piezas del paso 5 disponibles, achicar las dos vistas más grandes.

- **`nuevo-gasto-form.tsx` (1284 líneas, ~30 `useState`, ~40 funciones):**
  - `useLineasGasto` — un `useReducer` con las operaciones sobre líneas (agregar, quitar, renombrar, resolver provisoria, desvincular, actualizar, sumar captura). Hoy son una docena de funciones que escriben `lineas` con `setLineas`; como reducer quedan testeables como funciones puras si alguna lo merece.
  - `useReferenciasPrecio` — carga de referencias y márgenes, `referenciaDeLinea`, `sobreprecioDeLinea`, `ofertaSugeridaDeLinea`.
  - `SelectorComercio` (paso 5) reemplaza el bloque de emisor.
  - `useAvisoSalida` — la huella del formulario + `beforeunload` + `confirmarSalida`.
- **`catalogos-view.tsx` (893 líneas, 4 pestañas):** un componente por pestaña (`CategoriasTab`, `ItemsTab`, `ComerciosTab`, `ProveedoresTab`) y la vista sólo elige cuál mostrar.
- **`estado-cuenta-view.tsx` (883 líneas):** revisar después de lo anterior; candidatos naturales son la tabla de revisión y el panel de totales.

**Hecho cuando:** ningún componente supera ~500 líneas y el flujo de carga de un ticket de muchas líneas se comporta igual (mismo foco, mismos avisos, mismo aviso al salir).

**Estado: hecho en código; falta probar a mano los flujos.** Las páginas tocadas renderizan en `next dev` sin errores, pero ningún clic se probó. El más grande que queda es `escaner-comprobante.tsx` (481). Diferencias con lo escrito arriba:
- Eran ocho componentes arriba de 500, no tres: también `gastos-view`, `configuracion-ia-dialog`, `reportes-view`, `chat-ia-view` y `linea-gasto-fila`.
- Formulario de gasto (1216 → 469): `hooks/use-lineas-gasto.ts` (el reducer, más la hormiga heredada, que es la única escritura sobre las líneas que no sale de un gesto), `use-referencias-precio.ts` y `use-aviso-salida.ts`; los componentes `ComercioDelGasto` (envuelve a `SelectorComercio` con el genérico y la edición del comercio), `ItemsDelGasto`, `PanelCaptura`, `PieGasto` y `encabezados-gasto.tsx` (bandeja y revisión, con `destinoSiguiente`). `motivoNoGuardable`, `lineaDeCatalogo` y `claveIdsDeCatalogo` pasaron a `lib/lineas-gasto.ts`. El reducer es puro: el id provisorio y la clave con `Date.now()` llegan resueltos en la acción. No se le agregaron tests: ninguna de sus operaciones es aritmética que pueda guardar algo mal sin que se vea.
- `DialogosItem` (`dialogos-item.tsx`) reemplaza los seis `useState` que coordinaban el alta o la edición de un ítem con el desvío a "categoría faltante", y lo usan el formulario y la pestaña Ítems de /catalogos. Lo maneja un `pedido` (`nuevo` / `paraLinea` / `editar`).
- La columna "Tipo" de la línea pasó a `MarcasDeLinea` (`linea-gasto-fila` 588 → 470).
- /catalogos: `CategoriasTab`, `ItemsTab`, `ComerciosTab` y `ProveedoresTab` (`catalogo-*.tsx`). Las listas siguen copiadas a estado en la vista: eso es del paso 7. Las cuatro pestañas quedan montadas y se ocultan con `hidden`, así que la búsqueda y la página de cada una se conservan al cambiar de pestaña, igual que antes cuando ese estado vivía en la vista. `usePaginacion` + `PiePaginacion` (`paginacion.tsx`) lo comparten también con /gastos, que tenía una copia.
- /estado-cuenta (878 → 400): `SubidaEstadoCuenta`, que ahora es dueña del check de IA y del proveedor; `PausaPorBandeja` y `AvisoBorrador`; y `revision-estado-cuenta.tsx`, con los grupos, la fila, el badge de cuota de compra y la barra de totales.
- /gastos (771 → 283): `BarraFiltrosGastos` junto con `filtrarGastos` (puro) y `TablaGastos`. Los filtros pasaron a ser un solo objeto de estado.
- `configuracion-ia-dialog` → más `configuracion-ia-proveedor.tsx` (la ficha de cada proveedor) y `limites-proveedor-ia.tsx`. `reportes-view` → más `filtros-reporte.tsx` y `secciones-reporte.tsx`. `chat-ia-view` → más `lista-conversaciones.tsx`.

---

## Paso 7 — Una sola estrategia de sincronización cliente/servidor

Hoy conviven dos:

- `catalogos-view.tsx` (y `nuevo-gasto-form.tsx` para categorías) copia las props en `useState(…Iniciales)` y las parchea a mano con callbacks después de cada mutación. Las props nuevas que llegan tras un `revalidatePath` se ignoran: hay dos fuentes de verdad.
- `gastos-combinables-dialog.tsx` llama `router.refresh()` y deja que el servidor mande.

**Qué hacer:** adoptar `router.refresh()` como default (el servidor es la verdad, y las acciones ya revalidan). Mantener el parche local sólo donde la latencia se nota (por ejemplo, una categoría recién creada que hay que poder elegir en el mismo formulario), y documentar esas excepciones.

**Hecho cuando:** ninguna vista copia una lista del servidor a estado local salvo las excepciones escritas.

**Estado: hecho en código; falta probar a mano los flujos.** La estrategia que quedó no es `router.refresh()` sino algo más directo. Una server action que llama a `revalidatePath` sobre la página en la que está el usuario re-renderiza esa ruta **en la misma respuesta**, y el cliente aplica las props nuevas sin otro pedido (`node_modules/next/dist/docs/01-app/02-guides/server-actions.md`, "A single response carries data and UI"). Así que la regla es: **la action revalida la página que muestra el dato, y la vista lee sus props**. Ni copia en `useState` ni `router.refresh()`, que era un segundo render completo del servidor (en `/gastos`, volver a leer todos los gastos).
- `/catalogos` lee las props. Se fueron los setters de las cuatro pestañas y los parches de `ordenarPorNombre`. También se fueron los callbacks que sólo existían para parchear: `onCombinado`/`onDescartado` de `ItemsSimilaresDialog`, el `absorbidoId` de `FusionarComerciosDialog` y lo que devolvía `combinarItemsCatalogo` (el ítem y los pares descartados, que ahora no devuelve nada). Los callbacks de `NuevaCategoriaDialog`, `EmisorDialog`, `ProveedorCfeDialog` y `DialogosItem` pasaron a ser opcionales.
  - Al hacerlos opcionales apareció una trampa: `onEditada?.(desenvolver(await editarCategoria(...)))` **no llama a la action** si no se pasa `onEditada`, porque `f?.(args)` no evalúa los argumentos cuando `f` no existe. Pasaba en tres lugares (crear y editar categoría, editar comercio). Ahora la action se llama antes y el resultado va al callback.
- Se sacaron los once `router.refresh()` de `/gastos` (borrar, combinar, marcar revisados), de `/gastos-fijos` y de las cuotas en `/gastos/[id]`. En todos los casos la action ya revalidaba esa página (`revalidarGastos(gastoId)` cubre la ficha). Los del chat quedan: esa sección puede desaparecer.
- Los interruptores de `/ajustes` (proveedor activo, limitador, bandeja, WhatsApp) usaban una copia más una reversión manual si fallaba. Pasaron a `useOptimistic` sobre las props: el valor nuevo se ve mientras dura la transición, y después vale lo que diga el servidor, así que un error vuelve solo al valor guardado.

Excepciones escritas:
- **Categorías del formulario de gasto** (`conCategoriasCreadas`, `nuevo-gasto-form.tsx`): las props más las creadas en el mismo formulario. Una categoría nueva tiene que poder elegirse en el acto, y al editar un gasto `revalidarCatalogos` no incluye `/gastos/[id]/editar`. El estado guarda sólo las creadas acá, no una copia de la lista.
- **`borrador` de `/estado-cuenta`**: es el estado del flujo de importación. Lo mueven las lecturas del PDF (`analizarEstadoCuenta*`, `retomarBorradorEstadoCuenta`), que no revalidan, y el servidor sólo da el punto de partida.
- **`reporte` de `/reportes`**: no es una copia, es el resultado de la consulta que el cliente hace con sus filtros. La prop es la primera respuesta.
- **El chat** (`chat-ia-view.tsx`) se dejó como estaba.

Los demás `useState(prop)` son borradores de formulario (umbrales, endpoints, campos de IA y de WhatsApp, el comercio de una línea, el plan de cuotas), valores previos para ajustar estado durante el render, o la apertura inicial de un panel.

---

## Paso 8 — Escala de las consultas

Es el único paso que cambia cómo se leen los datos, por eso va al final.

- **`listarGastos`** trae todos los gastos con todas sus líneas, y `GastosView` filtra en el cliente. Con años de tickets de supermercado esto crece en cada carga de `/gastos`. Pasar los filtros de fecha (y comercio/búsqueda si conviene) al servidor, y paginar.
- **`obtenerResumenDashboard`** también recorre `listarGastosConDetalle` entero para calcular el mes. Reemplazar por consultas agregadas en SQL (`sum`, `group by`) acotadas al período.
- Mantener intacto el criterio de `noEsCompraEnCuotas` en las consultas nuevas: es lo que evita contar dos veces una compra en cuotas.

**Hecho cuando:** `/` y `/gastos` no leen gastos fuera del período que muestran, y los totales coinciden con los de antes del cambio sobre la misma base.

---

## Paso 9 — Reorganizar la documentación

`CLAUDE.md` pesa 126 KB y se carga en cada sesión de Claude Code. Es muy valioso, pero hoy es más bitácora de decisiones que guía.

- Dejar en `CLAUDE.md` los comandos, el mapa de capas (el del paso 3), las invariantes que no se pueden romper (API keys nunca exportadas, `accion` en toda escritura del cliente, `force-dynamic`, `ORDER BY id` en el historial del chat, nada de `UPPER()`/`LOWER()` de SQLite, etc.) y un índice.
- Mover el porqué de cada flujo a `docs/<area>.md` (QR/CFE, estado de cuenta, cuotas, bandeja y WhatsApp, IA, formulario de gasto) o al JSDoc de la función que lo implementa.
- Actualizar las rutas de archivo que hayan cambiado en los pasos 3 a 6.

Va último a propósito: hacerlo antes obligaría a reescribir las rutas dos veces.

**Hecho cuando:** `CLAUDE.md` entra en unas pocas páginas y cada decisión documentada vive en un solo lugar.
