/**
 * Lectura de un comprobante recibido y decisión de adónde va: a la bandeja o
 * directo a gasto. Lo llaman las acciones de `actions/entrantes.ts` y el
 * webhook; el almacenamiento de la bandeja está en `entrantes-server.ts`.
 */
import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { categorias, emisores, gastoItems, gastos, gastosEntrantes } from "@/db/schema";
import { montoDesdeQR, parsearQR } from "@/lib/cfe/qr";
import { leerAjuste, leerAjustesBandeja } from "@/lib/config-server";
import { esFechaISOValida } from "@/lib/formato";
import {
  claveComprobante,
  compararCompras,
  motivoDeRevision,
  parsearItemsEntrante,
  type FallaRecepcion,
  type ItemEntrante,
} from "@/lib/entrantes";
import {
  borrarEntrante,
  guardarImagenEntrante,
  leerImagenEntrante,
  registrarFallas,
} from "@/lib/entrantes-server";
import { buscarQREnImagen, imagenParaIA } from "@/lib/imagen-servidor";
import {
  lineasDesdeTicket,
  montoDeLinea,
  normalizarLineasDeServicio,
} from "@/lib/lineas-gasto";
import { interpretarLinkCfeConIA } from "@/lib/ia-server";
import type { Entrante, ItemTicket } from "@/db/tipos";
import { mensajeDe } from "@/lib/resultado";
import {
  consultarCFE,
  interpretarTicket,
  resolverItemContraCatalogo,
} from "@/lib/cfe-server";
import { guardarGasto, obtenerHormigaHeredada } from "@/lib/gastos-server";

type CanalEntrante = Entrante["canal"];
type Lectura = Pick<
  Entrante,
  | "estado"
  | "lectura"
  | "qrTexto"
  | "claveComprobante"
  | "emisorId"
  | "comercio"
  | "fecha"
  | "total"
  | "itemsJson"
  | "aviso"
  | "error"
>;

const LECTURA_VACIA: Lectura = {
  estado: "error",
  lectura: null,
  qrTexto: null,
  claveComprobante: null,
  emisorId: null,
  comercio: null,
  fecha: null,
  total: null,
  itemsJson: "[]",
  aviso: null,
  error: null,
};

function itemsCrudos(items: ItemTicket[]): string {
  const crudos: ItemEntrante[] = items.map((item) => ({
    nombre: item.nombreTicket,
    precio: item.precio,
    tamano: item.tamanoTicket,
    unidades: item.unidadesTicket,
    pesoTicket: item.pesoTicket,
    precioPorKiloTicket: item.precioPorKiloTicket,
  }));
  return JSON.stringify(crudos);
}

function unirAvisos(...avisos: (string | null | undefined)[]): string | null {
  const presentes = avisos.filter((a): a is string => Boolean(a));
  return presentes.length ? presentes.join(" ") : null;
}

const AVISO_ITEMS_CON_IA =
  "Los ítems se leyeron de la foto con IA: revisalos contra el papel.";

/**
 * Resuelve un QR (o el link de DGI equivalente) con el mismo `consultarCFE` del
 * escáner. Un comprobante que DGI no confirma queda en error pero conserva el
 * texto: reintentar no tiene que volver a leer la foto. Con aviso de moneda el
 * total queda sin convertir, así que no se guarda como monto en pesos; sin
 * detalle del proveedor queda el monto del propio QR, que es contra lo que se
 * cotejan los ítems que se carguen a mano o lea la IA.
 */
async function leerDesdeQR(
  qrTexto: string,
  lectura: "qr" | "link",
  fallas: FallaRecepcion[],
  avisoPrevio: string | null = null
): Promise<Lectura> {
  const r = await consultarCFE(qrTexto).catch(
    (e): Awaited<ReturnType<typeof consultarCFE>> => ({
      ok: false,
      error: mensajeDe(e, "error desconocido"),
    })
  );
  if (!r.ok) {
    fallas.push({
      paso: lectura === "link" ? "Validación en DGI del link leído con IA" : "Validación del QR en DGI",
      detalle: r.error,
    });
    return { ...LECTURA_VACIA, lectura, qrTexto, error: r.error };
  }

  const { resultado } = r;
  if (resultado.errorProveedor) {
    fallas.push({ paso: "Detalle del proveedor de CFE", detalle: resultado.errorProveedor });
  }
  return {
    estado: "pendiente",
    lectura,
    qrTexto,
    claveComprobante: claveComprobante(resultado.datosQR),
    emisorId: resultado.emisor.id,
    comercio: null,
    fecha: resultado.fechaISO,
    total: resultado.avisoMoneda
      ? null
      : (resultado.total ?? montoDesdeQR(resultado.datosQR.monto)),
    itemsJson: itemsCrudos(resultado.items),
    aviso: unirAvisos(
      avisoPrevio,
      resultado.errorProveedor,
      resultado.proveedorDetectado
        ? `El comercio no tenía proveedor de CFE: el detalle lo trajo ${resultado.proveedorDetectado}, que quedó asignado. Revisá que corresponda al ticket.`
        : null,
      resultado.avisoMoneda,
      lectura === "link"
        ? "El link se leyó de la foto con IA: revisá fecha y total contra el papel."
        : null
    ),
    error: null,
  };
}

/**
 * Un comprobante validado que llegó sin ítems (el comercio no tiene proveedor
 * de CFE mapeado, o el proveedor no contestó) los toma de la foto, leídos por
 * IA. El encabezado sigue siendo el del QR: emisor, fecha, número y total no
 * se pisan con lo que lea el modelo. Si la IA tampoco puede, queda como estaba
 * — sin ítems, para cargarlos a mano — y el aviso dice por qué.
 *
 * Es opcional (`bandeja_items_con_ia`, apagado salvo que se prenda): la foto
 * queda guardada y se puede abrir, así que mandarla a un tercero es decisión
 * del usuario y no algo que pase solo.
 */
async function completarItemsConIA(
  lectura: Lectura,
  imagen: Buffer,
  fallas: FallaRecepcion[]
): Promise<Lectura> {
  if (lectura.estado !== "pendiente" || parsearItemsEntrante(lectura.itemsJson).length) {
    return lectura;
  }
  if (!(await leerAjustesBandeja()).itemsConIA) return lectura;

  const ticket = await interpretarTicket({
    tipo: "imagen",
    ...(await imagenParaIA(imagen)),
  }).catch((e): Awaited<ReturnType<typeof interpretarTicket>> => ({
    ok: false,
    error: mensajeDe(e, "error desconocido"),
  }));
  if (ticket.aviso) fallas.push({ paso: "Ítems leídos con IA", detalle: ticket.aviso });
  if (!ticket.ok || !ticket.ticket?.items.length) {
    const motivo = ticket.ok ? "no encontró ninguno" : (ticket.error ?? "sin detalle");
    fallas.push({ paso: "Ítems leídos con IA", detalle: motivo });
    return {
      ...lectura,
      aviso: unirAvisos(
        lectura.aviso,
        `No se pudieron leer los ítems de la foto con IA (${motivo}): cargalos a mano o volvé a leer.`
      ),
    };
  }

  return {
    ...lectura,
    itemsJson: itemsCrudos(ticket.ticket.items),
    aviso: unirAvisos(
      lectura.aviso,
      ticket.aviso,
      AVISO_ITEMS_CON_IA
    ),
  };
}

/**
 * Lee una foto de comprobante en el orden en que cada camino es más confiable:
 * QR, link de DGI impreso (leído por IA y validado igual que un QR), y recién
 * al final el ticket entero leído por IA.
 */
async function leerImagen(imagen: Buffer, fallas: FallaRecepcion[]): Promise<Lectura> {
  const qr = await buscarQREnImagen(imagen).catch((e) => {
    fallas.push({
      paso: "Búsqueda del QR en la foto",
      detalle: mensajeDe(e, "error desconocido"),
    });
    return null;
  });
  if (qr) return completarItemsConIA(await leerDesdeQR(qr, "qr", fallas), imagen, fallas);

  const fuente = { tipo: "imagen" as const, ...(await imagenParaIA(imagen)) };

  const link = await interpretarLinkCfeConIA(fuente).catch(
    (e): Awaited<ReturnType<typeof interpretarLinkCfeConIA>> => ({
      ok: false,
      error: mensajeDe(e, "error desconocido"),
    })
  );
  if (!link.ok) {
    fallas.push({ paso: "Link de DGI leído con IA", detalle: link.error ?? "sin detalle" });
  } else if (link.aviso) {
    fallas.push({ paso: "Link de DGI leído con IA", detalle: link.aviso });
  }
  if (link.ok && link.link) {
    const desdeLink = await leerDesdeQR(link.link, "link", fallas, link.aviso ?? null);
    if (desdeLink.estado === "pendiente") {
      return completarItemsConIA(desdeLink, imagen, fallas);
    }
  }

  const ticket = await interpretarTicket(fuente).catch(
    (e): Awaited<ReturnType<typeof interpretarTicket>> => ({
      ok: false,
      error: mensajeDe(e, "error desconocido"),
    })
  );
  if (ticket.aviso) fallas.push({ paso: "Ticket leído con IA", detalle: ticket.aviso });
  if (!ticket.ok || !ticket.ticket) {
    fallas.push({ paso: "Ticket leído con IA", detalle: ticket.error ?? "sin detalle" });
    return {
      ...LECTURA_VACIA,
      error: ticket.error ?? "No se pudo leer el comprobante de la foto.",
    };
  }

  return {
    ...LECTURA_VACIA,
    estado: "pendiente",
    lectura: "ticket",
    comercio: ticket.ticket.comercio || null,
    fecha: esFechaISOValida(ticket.ticket.fecha) ? ticket.ticket.fecha : null,
    total: ticket.ticket.total,
    itemsJson: itemsCrudos(ticket.ticket.items),
    aviso: unirAvisos(
      ticket.aviso,
      "Leído de la foto con IA, sin comprobante validado: revisá ítems y precios contra el papel."
    ),
  };
}

export type ResultadoRecepcion =
  | {
      ok: true;
      destino: "bandeja";
      id: number;
      estado: Entrante["estado"];
      error: string | null;
      /** Por qué no se guardó solo; null si el guardado automático está apagado. */
      pendientePor: string | null;
    }
  | {
      ok: true;
      destino: "gasto";
      gastoId: number;
      comercio: string;
      total: number;
      /** Si resolvió la misma compra, que esperaba en la bandeja leída con IA. */
      resolvioPendiente: boolean;
    }
  | {
      ok: false;
      motivo: "en-bandeja" | "ya-cargado" | "link-incompleto";
      mensaje: string;
    };

/**
 * Si el comprobante ya está en la bandeja o ya es un gasto. El índice único de
 * `gastos` frenaría el segundo caso recién al guardar, después de haber hecho
 * revisar al usuario un comprobante que ya tenía.
 */
async function comprobanteRepetido(
  lectura: Lectura,
  ignorarEntranteId?: number
): Promise<Extract<ResultadoRecepcion, { ok: false }> | null> {
  if (!lectura.claveComprobante || !lectura.qrTexto) return null;

  const enBandeja = await db
    .select({ id: gastosEntrantes.id })
    .from(gastosEntrantes)
    .where(eq(gastosEntrantes.claveComprobante, lectura.claveComprobante));
  if (enBandeja.some((e) => e.id !== ignorarEntranteId)) {
    return {
      ok: false,
      motivo: "en-bandeja",
      mensaje: "Ese comprobante ya está en la bandeja de entrada.",
    };
  }

  if (lectura.emisorId !== null) {
    const datos = parsearQR(lectura.qrTexto);
    const cargado = await db
      .select({ id: gastos.id })
      .from(gastos)
      .where(
        and(
          eq(gastos.emisorId, lectura.emisorId),
          eq(gastos.tipoCfe, datos.tipoCfe),
          eq(gastos.serie, datos.serie),
          eq(gastos.numero, datos.numero)
        )
      )
      .limit(1);
    if (cargado.length) {
      return {
        ok: false,
        motivo: "ya-cargado",
        mensaje: "Ese comprobante ya está cargado como gasto.",
      };
    }
  }

  return null;
}

function compraDe(e: Pick<Lectura, "fecha" | "total" | "itemsJson">) {
  return { fecha: e.fecha, total: e.total, items: parsearItemsEntrante(e.itemsJson) };
}

/**
 * Busca la misma compra entre lo que espera en la bandeja y los gastos ya
 * cargados, por fecha, total e ítems: una foto leída con IA no trae el número
 * del comprobante, así que `comprobanteRepetido` no la reconoce. Dos lecturas
 * con número no se comparan: si fueran la misma ya habría coincidido.
 *
 * Contra un gasto sólo se avisa, nunca se descarta lo recibido: sus líneas ya
 * pasaron por el formulario y no se pueden comparar una a una.
 */
async function buscarCompraParecida(
  lectura: Lectura,
  ignorarEntranteId?: number
): Promise<{ pendiente: Entrante | null; aviso: string | null }> {
  if (lectura.estado !== "pendiente") return { pendiente: null, aviso: null };
  const compra = compraDe(lectura);

  const pendientes = (await db.select().from(gastosEntrantes))
    .filter(
      (e) =>
        e.id !== ignorarEntranteId &&
        e.estado === "pendiente" &&
        !(e.claveComprobante && lectura.claveComprobante)
    )
    .map((entrante) => ({
      entrante,
      parecido: compararCompras(compra, compraDe(entrante)),
    }));
  const pendiente = pendientes.find((p) => p.parecido === "misma")?.entrante ?? null;
  const enBandeja = pendientes.some((p) => p.parecido === "posible")
    ? "En la bandeja hay otro comprobante que puede ser esta misma compra: si es así, descartá uno de los dos."
    : null;

  let cargado: string | null = null;
  if (lectura.fecha !== null) {
    const delDia = await db
      .select({
        comercio: emisores.nombre,
        total: sql<number>`sum(${gastoItems.cantidad} * ${gastoItems.precio})`,
      })
      .from(gastos)
      .innerJoin(emisores, eq(emisores.id, gastos.emisorId))
      .innerJoin(gastoItems, eq(gastoItems.gastoId, gastos.id))
      .where(
        and(
          eq(gastos.fecha, lectura.fecha),
          lectura.claveComprobante ? isNull(gastos.serie) : undefined
        )
      )
      .groupBy(gastos.id);
    const gasto = delDia.find(
      (g) =>
        compararCompras(compra, { fecha: lectura.fecha, total: g.total, items: [] }) !==
        null
    );
    if (gasto) {
      cargado = `Ya hay un gasto de ${gasto.comercio} con la misma fecha y el mismo total: si es la misma compra, descartá este comprobante.`;
    }
  }

  return { pendiente, aviso: unirAvisos(cargado, enBandeja) };
}

/** Un comprobante validado que llegó sin ítems toma los que la IA ya había leído de la foto. */
function conItemsYaLeidos<T extends Lectura>(lectura: T, itemsJson: string): T {
  if (
    lectura.estado !== "pendiente" ||
    parsearItemsEntrante(lectura.itemsJson).length ||
    !parsearItemsEntrante(itemsJson).length
  ) {
    return lectura;
  }
  return {
    ...lectura,
    itemsJson,
    aviso: unirAvisos(lectura.aviso, AVISO_ITEMS_CON_IA),
  };
}

/**
 * La foto de una compra que ya esperaba en la bandeja: no entra otra vez, pero
 * le deja a la que está lo que le falte (la foto, si llegó por link, y los
 * ítems).
 */
async function sumarAPendiente(
  pendiente: Entrante,
  lectura: Lectura,
  imagen: Buffer | null
): Promise<Extract<ResultadoRecepcion, { ok: false }>> {
  const { itemsJson, aviso } = conItemsYaLeidos(pendiente, lectura.itemsJson);
  db.update(gastosEntrantes)
    .set({ itemsJson, aviso })
    .where(eq(gastosEntrantes.id, pendiente.id))
    .run();
  if (imagen && !pendiente.imagenRuta) await guardarImagenEntrante(pendiente.id, imagen);
  return {
    ok: false,
    motivo: "en-bandeja",
    mensaje:
      "Esa compra ya está en la bandeja de entrada, con la misma fecha y el mismo total.",
  };
}

/**
 * Intenta guardar el comprobante directo como gasto. Sólo pasa el que no deja
 * nada por decidir (ver `motivoDeRevision`); la marca hormiga se hereda por
 * ítem + comercio, igual que en el formulario.
 * @returns El gasto creado, o el motivo por el que tiene que revisarse a mano.
 */
async function guardarSiNoHayNadaQueRevisar(
  lectura: Lectura
): Promise<
  | { guardado: true; gastoId: number; comercio: string; total: number }
  | { guardado: false; motivo: string }
> {
  const resueltos = await Promise.all(
    parsearItemsEntrante(lectura.itemsJson).map((item) =>
      resolverItemContraCatalogo(item)
    )
  );
  const { lineas } = normalizarLineasDeServicio(
    lineasDesdeTicket(
      resueltos.map((item) => ({ ...item, bloqueada: item.itemCatalogo !== null }))
    ),
    await db.select().from(categorias)
  );

  const motivo = motivoDeRevision({
    lectura: lectura.lectura,
    aviso: lectura.aviso,
    total: lectura.total,
    lineas: lineas.map((l) => ({
      catalogada: l.item.id > 0,
      cantidad: l.cantidad,
      precio: montoDeLinea(l.precio),
    })),
    umbralCuotas: await leerAjuste("umbralCompraEnCuotas"),
  });
  if (motivo !== null) return { guardado: false, motivo };
  if (
    lectura.emisorId === null ||
    lectura.fecha === null ||
    lectura.total === null ||
    lectura.qrTexto === null
  ) {
    return { guardado: false, motivo: "Al comprobante le faltan datos." };
  }

  const hormigas = new Set(
    await obtenerHormigaHeredada(
      lectura.emisorId,
      lineas.map((l) => l.item.id)
    )
  );
  const { tipoCfe, serie, numero } = parsearQR(lectura.qrTexto);

  const { id } = await guardarGasto({
    emisorId: lectura.emisorId,
    fecha: lectura.fecha,
    tipoCfe,
    serie,
    numero,
    montoTotal: lectura.total,
    sinRevisar: true,
    items: lineas.map((l) => ({
      itemCatalogoId: l.item.id,
      categoriaId: l.categoriaId,
      cantidad: l.cantidad,
      unidad: l.unidad,
      precio: montoDeLinea(l.precio),
      esPesoDesconocido: l.esPesoDesconocido,
      esHormiga: hormigas.has(l.item.id),
    })),
  });

  const emisor = db
    .select({ nombre: emisores.nombre })
    .from(emisores)
    .where(eq(emisores.id, lectura.emisorId))
    .get();
  return {
    guardado: true,
    gastoId: id,
    comercio: emisor?.nombre ?? "",
    total: lectura.total,
  };
}

/** Recibe la foto de un comprobante: la lee y decide adónde va (ver `recibir`). */
export async function recibirImagen(
  imagen: Buffer,
  canal: CanalEntrante,
  mensajeWhatsappId: string | null = null
): Promise<ResultadoRecepcion> {
  return recibir(
    (fallas) => leerImagen(imagen, fallas),
    imagen,
    canal,
    mensajeWhatsappId
  );
}

/**
 * Recibe el link de DGI de un comprobante, tal como lo dio la cámara del
 * celular. Cuenta como un QR y no como el link que la IA lee de una foto: es
 * el contenido exacto del código, así que puede guardarse solo. Uno incompleto
 * no entra a la bandeja: volver a leerlo daría siempre lo mismo.
 */
export async function recibirLink(
  link: string,
  canal: CanalEntrante,
  mensajeWhatsappId: string | null = null
): Promise<ResultadoRecepcion> {
  try {
    parsearQR(link);
  } catch {
    return {
      ok: false,
      motivo: "link-incompleto",
      mensaje:
        "El link de DGI está incompleto: copialo entero desde la cámara y mandámelo de nuevo.",
    };
  }
  return recibir(
    (fallas) => leerDesdeQR(link, "qr", fallas),
    null,
    canal,
    mensajeWhatsappId
  );
}

/**
 * Lee un comprobante recibido y decide adónde va. Si no deja nada por decidir y el
 * guardado automático está activo, se guarda como gasto; si no, queda en la
 * bandeja hasta que el usuario lo revise. Si el guardado automático falla por
 * lo que sea, el comprobante no se pierde: cae a la bandeja como cualquier otro.
 *
 * Si la misma compra ya esperaba leída con IA, el comprobante validado ocupa su
 * lugar: conserva la foto, y los ítems si el proveedor no los trajo.
 */
async function recibir(
  leer: (fallas: FallaRecepcion[]) => Promise<Lectura>,
  imagen: Buffer | null,
  canal: CanalEntrante,
  mensajeWhatsappId: string | null
): Promise<ResultadoRecepcion> {
  const fallas: FallaRecepcion[] = [];
  try {
    return await guardarODejarEnBandeja(await leer(fallas), imagen, canal, fallas);
  } catch (e) {
    fallas.push({
      paso: "Recepción",
      detalle: mensajeDe(e, "error desconocido"),
    });
    throw e;
  } finally {
    registrarFallas(fallas, canal === "whatsapp" ? "whatsapp" : "subida", mensajeWhatsappId);
  }
}

async function guardarODejarEnBandeja(
  leida: Lectura,
  imagen: Buffer | null,
  canal: CanalEntrante,
  fallas: FallaRecepcion[]
): Promise<ResultadoRecepcion> {
  const repetido = await comprobanteRepetido(leida);
  if (repetido) return repetido;

  const { pendiente, aviso: avisoParecida } = await buscarCompraParecida(leida);
  if (pendiente && !leida.claveComprobante) {
    return sumarAPendiente(pendiente, leida, imagen);
  }
  const completa = pendiente ? conItemsYaLeidos(leida, pendiente.itemsJson) : leida;
  const lectura = { ...completa, aviso: unirAvisos(avisoParecida, completa.aviso) };

  let pendientePor: string | null = avisoParecida;
  if (
    lectura.estado === "pendiente" &&
    (await leerAjustesBandeja()).guardadoAutomatico
  ) {
    const intento = await guardarSiNoHayNadaQueRevisar(lectura).catch(
      (e): { guardado: false; motivo: string } => {
        const motivo = mensajeDe(e, "No se pudo guardar solo.");
        fallas.push({ paso: "Guardado automático", detalle: motivo });
        return { guardado: false, motivo };
      }
    );
    if (intento.guardado) {
      if (pendiente) await borrarEntrante(pendiente.id);
      return {
        ok: true,
        destino: "gasto",
        gastoId: intento.gastoId,
        comercio: intento.comercio,
        total: intento.total,
        resolvioPendiente: pendiente !== null,
      };
    }
    pendientePor ??= intento.motivo;
  }

  let id: number;
  if (pendiente) {
    id = pendiente.id;
    db.update(gastosEntrantes).set(lectura).where(eq(gastosEntrantes.id, id)).run();
  } else {
    id = db
      .insert(gastosEntrantes)
      .values({ ...lectura, canal, recibidoEn: new Date().toISOString() })
      .returning({ id: gastosEntrantes.id })
      .get().id;
  }
  if (imagen) await guardarImagenEntrante(id, imagen);

  return {
    ok: true,
    destino: "bandeja",
    id,
    estado: lectura.estado,
    error: lectura.error,
    pendientePor,
  };
}

/**
 * Vuelve a leer un entrante: desde su QR si ya lo tenía (alcanza con repetir la
 * consulta, por ejemplo después de mapear el proveedor del comercio) o desde la
 * foto guardada si nunca se llegó a leer. Si el proveedor sigue sin traer los
 * ítems, quedan los que ya se habían leído de la foto con IA.
 */
export async function reprocesarEntrante(
  id: number
): Promise<{ ok: boolean; error?: string }> {
  const entrante = db
    .select()
    .from(gastosEntrantes)
    .where(eq(gastosEntrantes.id, id))
    .get();
  if (!entrante) return { ok: false, error: "Ese comprobante ya no está en la bandeja." };

  const imagen = entrante.imagenRuta
    ? await leerImagenEntrante(entrante.imagenRuta)
    : null;

  const fallas: FallaRecepcion[] = [];
  let lectura: Lectura;
  try {
    if (entrante.qrTexto) {
      lectura = await leerDesdeQR(
        entrante.qrTexto,
        entrante.lectura === "link" ? "link" : "qr",
        fallas
      );
      if (imagen) lectura = await completarItemsConIA(lectura, imagen, fallas);
      if (entrante.aviso?.includes(AVISO_ITEMS_CON_IA)) {
        lectura = conItemsYaLeidos(lectura, entrante.itemsJson);
      }
    } else if (entrante.imagenRuta) {
      if (!imagen) return { ok: false, error: "No se encontró la foto guardada." };
      lectura = await leerImagen(imagen, fallas);
    } else {
      return { ok: false, error: "No hay foto ni QR para volver a leer." };
    }
  } finally {
    registrarFallas(fallas, "reintento");
  }

  const repetido = await comprobanteRepetido(lectura, id);
  if (repetido) return { ok: false, error: repetido.mensaje };

  const parecida = await buscarCompraParecida(lectura, id);
  lectura.aviso = unirAvisos(
    parecida.aviso,
    parecida.pendiente
      ? "Esta misma compra está en otro comprobante de la bandeja: descartá uno de los dos."
      : null,
    lectura.aviso
  );

  db.update(gastosEntrantes).set(lectura).where(eq(gastosEntrantes.id, id)).run();
  return lectura.estado === "pendiente"
    ? { ok: true }
    : { ok: false, error: lectura.error ?? "No se pudo leer el comprobante." };
}

