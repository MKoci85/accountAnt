import "server-only";

import { esRepetido } from "@/lib/acciones-server";
import { db } from "@/db";
import {
  gastos,
  gastoItems,
  categorias,
  emisores,
  itemsCatalogo,
  comprasEnCuotas,
  cuotasCompra,
  gastosCombinablesDescartados,
} from "@/db/schema";
import { and, asc, desc, eq, gte, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { agruparGastosCombinables, clavePar } from "@/lib/duplicados";
import { sumarMeses } from "@/lib/fechas";
import { mesEnCurso, redondearCentavos } from "@/lib/formato";
import {
  limitesDeRango,
  type ConsultaGastos,
  type FiltrosGastos,
} from "@/lib/filtros-gastos";
import { ITEM_PAGO_TARJETA } from "@/lib/clasificacion-comercios";
import {
  fechaLimiteVentanaPrecio,
  normalizarUnidad,
  superaReferencia,
  claveReferencia,
  referenciasDePrecio,
  type UnidadMedida,
} from "@/lib/precios-referencia";
import { leerAjuste } from "@/lib/config-server";
import {
  crearPlan,
  noEsCompraEnCuotas,
  vincularCuotasImportadas,
  type DatosPlan,
} from "@/lib/compras-cuotas-server";

export type NuevoGastoItem = {
  itemCatalogoId?: number | null;
  descripcion?: string | null;
  categoriaId: number;
  cantidad: number;
  unidad?: UnidadMedida;
  precio: number;
  esHormiga?: boolean;
  esSobreprecio?: boolean;
  sobreprecioResuelto?: boolean;
  esPrecioBase?: boolean;
  esPesoDesconocido?: boolean;
  esOferta?: boolean;
};

export const columnasReferencia = {
  gastoItemId: gastoItems.id,
  itemCatalogoId: gastoItems.itemCatalogoId,
  unidad: gastoItems.unidad,
  precio: gastoItems.precio,
  fecha: gastos.fecha,
  esPrecioBase: gastoItems.esPrecioBase,
  esOferta: gastoItems.esOferta,
  esPesoDesconocido: gastoItems.esPesoDesconocido,
};

export async function obtenerPreciosReferencia(
  itemCatalogoIds: number[],
  fechaGasto: string,
  excluirGastoId?: number
) {
  if (!itemCatalogoIds.length) return new Map<string, number>();

  const fechaLimite = fechaLimiteVentanaPrecio(
    fechaGasto,
    await leerAjuste("ventanaMesesReferencia")
  );
  const condiciones = [
    inArray(gastoItems.itemCatalogoId, itemCatalogoIds),
    gte(gastos.fecha, fechaLimite),
  ];
  if (excluirGastoId) {
    condiciones.push(sql`${gastoItems.gastoId} != ${excluirGastoId}`);
  }

  const filas = await db
    .select(columnasReferencia)
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .where(and(...condiciones));

  return new Map(
    [...referenciasDePrecio(filas, fechaLimite)].map(([clave, compra]) => [
      clave,
      compra.precio,
    ])
  );
}

export async function obtenerIdItemPagoTarjeta() {
  const [item] = await db
    .select({ id: itemsCatalogo.id })
    .from(itemsCatalogo)
    .where(sql`minusculas(${itemsCatalogo.nombre}) = ${ITEM_PAGO_TARJETA.toLowerCase()}`)
    .limit(1);
  return item?.id;
}

export async function conSobreprecioDetectado(
  items: NuevoGastoItem[],
  fechaGasto: string,
  excluirGastoId?: number
) {
  const idPagoTarjeta = await obtenerIdItemPagoTarjeta();

  const idsComparables = items
    .map((i) => i.itemCatalogoId)
    .filter((id): id is number => id != null && id !== idPagoTarjeta);

  const preciosReferencia = await obtenerPreciosReferencia(
    idsComparables,
    fechaGasto,
    excluirGastoId
  );
  const margen = await leerAjuste("margenSobreprecioPeso");

  return items.map((item) => {
    if (item.esPesoDesconocido) return { ...item, esSobreprecio: false };
    if (item.esOferta) return { ...item, esSobreprecio: false };
    if (item.esPrecioBase) return { ...item, esSobreprecio: false };
    if (item.itemCatalogoId != null && item.itemCatalogoId === idPagoTarjeta) {
      return { ...item, esSobreprecio: false };
    }
    if (item.sobreprecioResuelto) {
      return { ...item, esSobreprecio: !!item.esSobreprecio };
    }
    if (item.esSobreprecio) return item;
    if (item.itemCatalogoId == null) {
      return { ...item, esSobreprecio: false };
    }
    const unidad = normalizarUnidad(item.unidad);
    const referencia = preciosReferencia.get(
      claveReferencia(item.itemCatalogoId, unidad)
    );
    return {
      ...item,
      esSobreprecio:
        referencia !== undefined &&
        superaReferencia(item.precio, referencia, unidad, margen),
    };
  });
}

export function filasGastoItems(gastoId: number, items: NuevoGastoItem[]) {
  return items.map((item) => ({
    gastoId,
    itemCatalogoId: item.itemCatalogoId ?? null,
    descripcion: item.descripcion ?? null,
    categoriaId: item.categoriaId,
    cantidad: item.cantidad,
    unidad: normalizarUnidad(item.unidad),
    precio: item.precio,
    esHormiga: item.esHormiga ?? false,
    esSobreprecio: item.esSobreprecio ?? false,
    esPrecioBase: item.esPrecioBase ?? false,
    esOferta: item.esOferta ?? false,
    esPesoDesconocido: item.esPesoDesconocido ?? false,
  }));
}

export type NuevoGastoDatos = {
  emisorId: number;
  fecha: string;
  items: NuevoGastoItem[];
  tipoCfe?: string;
  serie?: string;
  numero?: string;
  montoTotal?: number | null;
  gastoFijoId?: number | null;
  /** Comprobante de la bandeja de entrada que este gasto resuelve. */
  entranteId?: number;
  /** Guardado automático: queda marcado hasta que el usuario lo revise. */
  sinRevisar?: boolean;
  /** Se pagó en cuotas: el gasto queda como compra y suman sus cuotas. */
  cuotas?: DatosPlan;
};

/**
 * Inserta el gasto y sus líneas, con la detección de sobreprecio ya resuelta.
 * No revalida ni redirige: es el paso común entre el formulario (que navega a
 * `/gastos`) y el pago de un gasto fijo (que se queda en su pantalla).
 * @returns El id del gasto creado.
 */
export async function guardarGasto(
  datos: NuevoGastoDatos
): Promise<{ id: number }> {
  if (!datos.items.length) {
    throw new Error("El gasto necesita al menos un ítem");
  }

  const items = await conSobreprecioDetectado(datos.items, datos.fecha);

  try {
    return db.transaction((tx) => {
      const gasto = tx
        .insert(gastos)
        .values({
          fecha: datos.fecha,
          emisorId: datos.emisorId,
          tipoCfe: datos.tipoCfe ?? null,
          serie: datos.serie ?? null,
          numero: datos.numero ?? null,
          montoTotal: datos.montoTotal ?? null,
          creadoEn: new Date().toISOString(),
          gastoFijoId: datos.gastoFijoId ?? null,
          sinRevisar: datos.sinRevisar ?? false,
        })
        .returning()
        .get();

      tx.insert(gastoItems).values(filasGastoItems(gasto.id, items)).run();

      if (datos.cuotas) {
        vincularCuotasImportadas(tx, crearPlan(tx, gasto.id, datos.cuotas));
      }

      return { id: gasto.id };
    });
  } catch (e) {
    if (esRepetido(e)) {
      throw new Error("Este comprobante ya fue cargado antes para este comercio.");
    }
    throw e;
  }
}

export type GastoResumen = {
  id: number;
  fecha: string;
  creadoEn: string | null;
  emisorId: number;
  emisorNombre: string;
  emisorGenerico: boolean;
  sinComprobante: boolean;
  emisorPendiente: boolean;
  /** Guardado automático que todavía no se revisó. */
  sinRevisar: boolean;
  categorias: { id: number; nombre: string; color: string | null }[];
  itemsNombres: string[];
  /** Ítems del catálogo del gasto, para bajar desde /reportes a un ítem exacto. */
  itemsIds: number[];
  cantidadItems: number;
  montoTotal: number;
  /** Es una compra en cuotas: no suma, suman sus cuotas. */
  enCuotas: { cantidad: number; pagadas: number } | null;
  /** Es la cuota de una compra en cuotas. */
  cuotaDe: { numero: number; cantidad: number; compraGastoId: number } | null;
};

/**
 * El resumen de los gastos dados, en el orden de /gastos (fecha y alta, del
 * más nuevo al más viejo). Recibe ids, no un filtro: quien llama decide qué
 * gastos mira, y acá sólo se leen sus líneas.
 */
export function resumenesDeGastos(ids: number[]): GastoResumen[] {
  if (ids.length === 0) return [];
  const filas = db
    .select({
      gastoId: gastos.id,
      fecha: gastos.fecha,
      creadoEn: gastos.creadoEn,
      serie: gastos.serie,
      sinRevisar: gastos.sinRevisar,
      emisorId: emisores.id,
      emisorNombre: emisores.nombre,
      emisorRuc: emisores.ruc,
      emisorGenerico: emisores.esGenerico,
      proveedorCfeId: emisores.proveedorCfeId,
      categoriaId: categorias.id,
      categoriaNombre: categorias.nombre,
      categoriaColor: categorias.color,
      itemId: itemsCatalogo.id,
      itemNombre: itemsCatalogo.nombre,
      descripcionLinea: gastoItems.descripcion,
      cantidad: gastoItems.cantidad,
      unidad: gastoItems.unidad,
      precio: gastoItems.precio,
    })
    .from(gastos)
    .innerJoin(emisores, eq(gastos.emisorId, emisores.id))
    .leftJoin(gastoItems, eq(gastoItems.gastoId, gastos.id))
    .leftJoin(categorias, eq(categorias.id, gastoItems.categoriaId))
    .leftJoin(itemsCatalogo, eq(itemsCatalogo.id, gastoItems.itemCatalogoId))
    .where(inArray(gastos.id, ids))
    .orderBy(desc(gastos.fecha), desc(gastos.id), asc(gastoItems.id))
    .all();

  const compras = new Map(
    db
      .select({
        gastoId: comprasEnCuotas.gastoId,
        cantidad: comprasEnCuotas.cantidadCuotas,
        pagadas: sql<number>`coalesce(sum(${cuotasCompra.pagada}), 0)`,
      })
      .from(comprasEnCuotas)
      .leftJoin(cuotasCompra, eq(cuotasCompra.compraId, comprasEnCuotas.id))
      .where(inArray(comprasEnCuotas.gastoId, ids))
      .groupBy(comprasEnCuotas.id)
      .all()
      .map((c) => [c.gastoId, { cantidad: c.cantidad, pagadas: c.pagadas }])
  );
  const cuotas = new Map(
    db
      .select({
        gastoId: cuotasCompra.gastoId,
        numero: cuotasCompra.numero,
        cantidad: comprasEnCuotas.cantidadCuotas,
        compraGastoId: comprasEnCuotas.gastoId,
      })
      .from(cuotasCompra)
      .innerJoin(comprasEnCuotas, eq(comprasEnCuotas.id, cuotasCompra.compraId))
      .where(inArray(cuotasCompra.gastoId, ids))
      .all()
      .map(({ gastoId, ...c }) => [gastoId, c])
  );

  const porGasto = new Map<number, GastoResumen>();

  for (const fila of filas) {
    let gasto = porGasto.get(fila.gastoId);
    if (!gasto) {
      gasto = {
        id: fila.gastoId,
        fecha: fila.fecha,
        creadoEn: fila.creadoEn,
        emisorId: fila.emisorId,
        emisorNombre: fila.emisorNombre,
        emisorGenerico: fila.emisorGenerico,
        sinComprobante: fila.serie === null,
        emisorPendiente:
          fila.emisorRuc !== null && fila.proveedorCfeId === null,
        sinRevisar: fila.sinRevisar,
        categorias: [],
        itemsNombres: [],
        itemsIds: [],
        cantidadItems: 0,
        montoTotal: 0,
        enCuotas: compras.get(fila.gastoId) ?? null,
        cuotaDe: cuotas.get(fila.gastoId) ?? null,
      };
      porGasto.set(fila.gastoId, gasto);
    }
    if (fila.categoriaId && !gasto.categorias.some((c) => c.id === fila.categoriaId)) {
      gasto.categorias.push({
        id: fila.categoriaId,
        nombre: fila.categoriaNombre!,
        color: fila.categoriaColor,
      });
    }
    const nombre = fila.itemNombre ?? fila.descripcionLinea;
    if (nombre) {
      gasto.itemsNombres.push(nombre);
    }
    if (fila.itemId !== null && !gasto.itemsIds.includes(fila.itemId)) {
      gasto.itemsIds.push(fila.itemId);
    }
    if (fila.cantidad !== null && fila.precio !== null) {
      gasto.cantidadItems += 1;
      gasto.montoTotal += fila.cantidad * fila.precio;
    }
  }

  return Array.from(porGasto.values());
}

function tieneLinea(condicion: SQL) {
  return sql`exists (select 1 from ${gastoItems} left join ${itemsCatalogo} on ${itemsCatalogo.id} = ${gastoItems.itemCatalogoId} where ${gastoItems.gastoId} = ${gastos.id} and ${condicion})`;
}

/**
 * Los filtros de /gastos como condición SQL. La búsqueda usa `minusculas`
 * (`db/index.ts`) y `instr`, no `lower()` ni `like`: los de SQLite sólo pasan a
 * minúsculas el ASCII, y `like` tomaría un `%` o un `_` tipeado como comodín.
 */
function condicionDeFiltros(filtros: FiltrosGastos, hoy: Date): SQL | undefined {
  const condiciones: SQL[] = [];
  if (filtros.categoriaId !== "todas") {
    condiciones.push(tieneLinea(eq(gastoItems.categoriaId, Number(filtros.categoriaId))));
  }
  if (filtros.emisorId !== "todos") {
    condiciones.push(eq(gastos.emisorId, Number(filtros.emisorId)));
  }
  if (filtros.item) {
    condiciones.push(tieneLinea(eq(gastoItems.itemCatalogoId, filtros.item.id)));
  }
  const limites = limitesDeRango(filtros, hoy);
  if (limites) {
    const fecha =
      filtros.campoFecha === "gasto" ? sql`${gastos.fecha}` : sql`date(${gastos.creadoEn}, 'localtime')`;
    condiciones.push(sql`${fecha} is not null`);
    if (limites.desde) condiciones.push(sql`${fecha} >= ${limites.desde}`);
    if (limites.hasta) condiciones.push(sql`${fecha} <= ${limites.hasta}`);
  }
  const q = filtros.busqueda.trim().toLowerCase();
  if (q) {
    condiciones.push(
      or(
        sql`instr(minusculas(${emisores.nombre}), ${q}) > 0`,
        tieneLinea(
          sql`instr(minusculas(coalesce(${itemsCatalogo.nombre}, ${gastoItems.descripcion})), ${q}) > 0`
        )
      )!
    );
  }
  return condiciones.length > 0 ? and(...condiciones) : undefined;
}

export function contarGastos(): number {
  return db.select({ n: sql<number>`count(*)` }).from(gastos).get()?.n ?? 0;
}

export function contarGastosSinRevisar(): number {
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(gastos)
      .where(eq(gastos.sinRevisar, true))
      .get()?.n ?? 0
  );
}

/**
 * Una página de /gastos: sólo se leen las líneas de los gastos que se
 * muestran. `soloSinRevisar` no hace nada si no queda ninguno sin revisar,
 * para que un link viejo a `?automaticos=1` no muestre una lista vacía.
 */
export function paginaDeGastos(consulta: ConsultaGastos, hoy: Date) {
  const soloSinRevisar = consulta.soloSinRevisar && contarGastosSinRevisar() > 0;
  const condicion = soloSinRevisar
    ? eq(gastos.sinRevisar, true)
    : condicionDeFiltros(consulta.filtros, hoy);

  const total =
    db
      .select({ n: sql<number>`count(*)` })
      .from(gastos)
      .innerJoin(emisores, eq(gastos.emisorId, emisores.id))
      .where(condicion)
      .get()?.n ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / consulta.porPagina));
  const pagina = Math.min(consulta.pagina, totalPaginas);

  const ids = db
    .select({ id: gastos.id })
    .from(gastos)
    .innerJoin(emisores, eq(gastos.emisorId, emisores.id))
    .where(condicion)
    .orderBy(desc(gastos.fecha), desc(gastos.id))
    .limit(consulta.porPagina)
    .offset((pagina - 1) * consulta.porPagina)
    .all()
    .map((f) => f.id);

  return {
    gastos: resumenesDeGastos(ids),
    total,
    pagina,
    totalPaginas,
    soloSinRevisar,
  };
}

/** Las claves (`clavePar`) de los pares que el usuario marcó como compras distintas. */
export function clavesCombinablesDescartados(): Set<string> {
  return new Set(
    db
      .select({
        menor: gastosCombinablesDescartados.gastoMenorId,
        mayor: gastosCombinablesDescartados.gastoMayorId,
      })
      .from(gastosCombinablesDescartados)
      .all()
      .map((f) => clavePar(f.menor, f.mayor))
  );
}

/**
 * Los grupos de gastos que `combinarGastos` aceptaría juntar, sobre toda la
 * historia. SQL sólo preselecciona los gastos que comparten comercio no
 * genérico y fecha con otro; la regla sigue siendo `agruparGastosCombinables`.
 */
export function gruposGastosCombinables(): GastoResumen[][] {
  const ids = db
    .select({ id: gastos.id })
    .from(gastos)
    .innerJoin(emisores, eq(gastos.emisorId, emisores.id))
    .where(
      and(
        eq(emisores.esGenerico, false),
        sql`exists (select 1 from ${gastos} as otro where otro.emisor_id = ${gastos.emisorId} and otro.fecha = ${gastos.fecha} and otro.id <> ${gastos.id})`
      )
    )
    .all()
    .map((f) => f.id);
  const candidatos = resumenesDeGastos(ids);
  const porId = new Map(candidatos.map((g) => [g.id, g]));
  return agruparGastosCombinables(
    candidatos.map((g) => ({ ...g, enCuotas: !!g.enCuotas || !!g.cuotaDe })),
    clavesCombinablesDescartados()
  ).map((grupo) => grupo.map((id) => porId.get(id)!));
}

/**
 * Lo gastado entre dos fechas ISO, inclusive, sumado en SQL con la misma regla
 * que `/reportes`: una compra en cuotas no suma, suman sus cuotas
 * (`noEsCompraEnCuotas`).
 */
function sumaEntre(desde: string, hasta: string) {
  const importe = sql`${gastoItems.precio} * ${gastoItems.cantidad}`;
  const suma = db
    .select({
      total: sql<number>`coalesce(sum(${importe}), 0)`,
      lineas: sql<number>`count(*)`,
      hormiga: sql<number>`coalesce(sum(case when ${gastoItems.esHormiga} then ${importe} else 0 end), 0)`,
      lineasHormiga: sql<number>`coalesce(sum(case when ${gastoItems.esHormiga} then 1 else 0 end), 0)`,
    })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .where(and(gte(gastos.fecha, desde), lte(gastos.fecha, hasta), noEsCompraEnCuotas))
    .get();
  return suma ?? { total: 0, lineas: 0, hormiga: 0, lineasHormiga: 0 };
}

/**
 * Lo que muestra el dashboard: el mes en curso, cuánto va contra el mes
 * anterior hasta el mismo día, y lo hormiga del año. Una compra en cuotas
 * cuenta como gasto registrado pero no suma.
 */
export function resumenDelMes(hoy: Date) {
  const { desde, hasta } = mesEnCurso(hoy);
  const finDeMes = `${desde.slice(0, 7)}-31`;
  const enElMes = and(gte(gastos.fecha, desde), lte(gastos.fecha, finDeMes));
  const montos = sumaEntre(desde, finDeMes);

  const hastaAnterior = sumarMeses(hasta, -1);
  const anterior = sumaEntre(sumarMeses(desde, -1), hastaAnterior);
  const anio = sumaEntre(`${hasta.slice(0, 4)}-01-01`, hasta);

  const cantidad =
    db.select({ n: sql<number>`count(*)` }).from(gastos).where(enElMes).get()?.n ?? 0;

  const recientes = db
    .select({ id: gastos.id })
    .from(gastos)
    .where(enElMes)
    .orderBy(desc(gastos.fecha), desc(gastos.id))
    .limit(5)
    .all()
    .map((f) => f.id);

  return {
    total: montos.total,
    hormiga: montos.hormiga,
    comparacion:
      anterior.lineas > 0
        ? {
            hastaAnterior,
            diferencia: redondearCentavos(
              redondearCentavos(sumaEntre(desde, hasta).total) - redondearCentavos(anterior.total)
            ),
          }
        : null,
    hormigaDelAnio: {
      monto: redondearCentavos(anio.hormiga),
      compras: anio.lineasHormiga,
    },
    cantidad,
    recientes: resumenesDeGastos(recientes),
  };
}

/**
 * De los ítems dados, cuáles heredan la marca de gasto hormiga en ese comercio.
 * La calificación es de ítem + comercio, nunca del ítem solo: el mismo café es
 * hormiga en el bar de la esquina y no lo es en una estación de ruta. Alcanza
 * con una compra marcada ahí: se lee el dato actual, así que la forma de
 * apagar la herencia es desmarcar esas compras.
 * @returns Ids de ítems de catálogo con alguna compra hormiga en ese comercio.
 */
export async function obtenerHormigaHeredada(
  emisorId: number,
  itemCatalogoIds: number[]
): Promise<number[]> {
  const ids = Array.from(new Set(itemCatalogoIds));
  if (!ids.length) return [];

  const filas = await db
    .selectDistinct({ itemCatalogoId: gastoItems.itemCatalogoId })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastoItems.gastoId, gastos.id))
    .where(
      and(
        eq(gastos.emisorId, emisorId),
        inArray(gastoItems.itemCatalogoId, ids),
        eq(gastoItems.esHormiga, true)
      )
    );

  return filas.flatMap((f) => (f.itemCatalogoId === null ? [] : [f.itemCatalogoId]));
}
