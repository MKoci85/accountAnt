import "server-only";

import { db } from "@/db";
import {
  gastos,
  gastoItems,
  emisores,
  categorias,
  emisorAlias,
  gastosEntrantes,
  estadosCuenta,
  movimientosEstadoCuenta,
} from "@/db/schema";
import { entrantesEnConflicto, parsearItemsEntrante } from "@/lib/entrantes";
import { and, eq, gte, isNotNull, lte, ne, sql } from "drizzle-orm";
import {
  cierreSugerido,
  cuotaDe,
  fecharCuotas,
  sinCuota,
  separarDescuentos,
  type Cuota,
  type MovimientoEstadoCuenta,
} from "@/lib/estado-cuenta";
import {
  comprasParaCruce,
  gastosDeCuotas,
  noEsCompraEnCuotas,
} from "@/lib/compras-cuotas-server";
import {
  cuotaParaLinea,
  cuotasEsperadas,
  pareceCompraEntera,
  type CompraParaCruce,
  type CuotaEsperada,
} from "@/lib/cuotas";
import {
  clasificarLinea,
  sugerirCategoriaComercio,
  CATEGORIA_FALLBACK,
} from "@/lib/clasificacion-comercios";
import { obtenerCotizacionCacheada } from "@/lib/bcu";
import { redondearCentavos } from "@/lib/formato";
import type { Categoria, Emisor } from "@/db/tipos";
import { sumarDias } from "@/lib/fechas";
import {
  TOLERANCIA_DIAS,
  TOLERANCIA_MONTO,
  cruzarExactos,
  gastoParecido,
  type GastoACruzar,
  type LineaACruzar,
} from "@/lib/cruce-estado-cuenta";

/**
 * - `ya_registrada`: coincide en fecha e importe con un gasto cargado.
 * - `posible_duplicado`: no coincide del todo, pero hay un gasto muy parecido
 *   (`gastoParecido`); el usuario dice si es ese o una compra aparte.
 * - `cuota_compra`: es la cuota de una compra registrada en cuotas.
 * - `directo` / `faltante`: no hay nada parecido cargado; directo es un rubro
 *   que se reconoce solo (combustible, telepeaje, suscripción, cargo del banco).
 * - `sin_cotizacion`: en dólares, sin cotización del BCU para convertirla.
 */
export type EstadoLinea =
  | "directo"
  | "ya_registrada"
  | "posible_duplicado"
  | "faltante"
  | "sin_cotizacion"
  | "cuota_compra";

/** El gasto cargado con el que cruzó una línea, o al que se parece. */
export type GastoDeLinea = {
  id: number;
  fecha: string;
  total: number;
  comercio: string;
};

/**
 * La cuota de una compra en cuotas que es una línea. Con `nueva`, la compra
 * todavía es un gasto común que parece ser la compra entera: al importar se
 * convierte en compra en cuotas, con el recargo que se deduce de la línea.
 */
type CuotaDeCompraEnLinea = {
  cuotaId: number | null;
  compraGastoId: number;
  emisorId: number;
  emisorNombre: string;
  fechaCompra: string;
  numero: number;
  cantidad: number;
  importeCalculado: number | null;
  nueva: { total: number; interesPct: number } | null;
};

export type LineaAnalizada = {
  indice: number;
  fecha: string;
  /** La fecha de compra impresa, cuando la línea es una cuota fechada al cierre. */
  fechaCompra: string | null;
  descripcion: string;
  montoOriginal: number;
  moneda: "UYU" | "USD";
  montoPesos: number | null;
  /** La cuota que es la línea; null si es una compra al contado. */
  cuota: Cuota | null;
  /** La compra en cuotas registrada de la que es cuota, si se encontró. */
  cuotaCompra: CuotaDeCompraEnLinea | null;
  cotizacion: number | null;
  estado: EstadoLinea;
  emisorSugerido: string;
  emisorId: number | null;
  categoriaSugerida: string;
  categoriaId: number | null;
  emisorDesdeTexto: boolean;
  rubro: string | null;
  /**
   * El gasto que la línea ya es (`ya_registrada`) o que podría ser
   * (`posible_duplicado`): si no se importa, queda vinculada a ese gasto.
   */
  gastoExistenteId: number | null;
  gastoExistente: GastoDeLinea | null;
};

export type AnalisisEstadoCuenta = {
  lineas: LineaAnalizada[];
  resumen: {
    total: number;
    directos: number;
    yaRegistradas: number;
    faltantes: number;
    sinCotizacion: number;
    cuotasDeCompras: number;
    posiblesDuplicados: number;
    totalPesos: number;
  };
  desde: string | null;
  hasta: string | null;
  /** Los datos del encabezado del PDF; sin cierre no se puede importar. */
  cabecera: CabeceraAnalisis;
  /** La fecha de cierre a proponer si el PDF no la trae (`cierreSugerido`). */
  cierreSugerido: string | null;
  /**
   * Los importes negativos del resumen (reducción de IVA, bonificaciones,
   * devoluciones), sólo como suma: no son líneas a revisar ni se importan.
   */
  descuentos: DescuentosEstadoCuenta;
  /**
   * Comprobantes de la bandeja que podrían ser alguno de estos movimientos.
   * Mientras haya alguno la importación no sigue: los movimientos quedan en
   * borrador hasta que se confirmen o descarten.
   */
  conflictosBandeja: ConflictoConBandeja[];
  /**
   * Cuotas de compras registradas que tendrían que estar en este estado de
   * cuenta y no se cruzaron con ninguna línea: o se calcularon mal, o el
   * banco las marca de una forma que no se reconoce.
   */
  cuotasEsperadas: CuotaEsperada[];
  /** La fila del registro de estados de cuenta; null si no se registró. */
  estadoCuentaId: number | null;
};

export type CabeceraAnalisis = {
  banco: string | null;
  cierre: string | null;
  vencimiento: string | null;
  tarjeta: string | null;
};

type DescuentosEstadoCuenta = {
  cantidad: number;
  /** En pesos, con los de USD convertidos a la cotización de su fecha. */
  pesos: number;
  /** Los de USD para los que el BCU no dio cotización: quedan sin convertir. */
  usdSinCotizacion: number;
};

export type ConflictoConBandeja = {
  entranteId: number;
  comercio: string | null;
  fecha: string | null;
  total: number | null;
  /** Se puede abrir en el formulario (false = todavía no se pudo leer). */
  revisable: boolean;
  /** Descripciones de los movimientos con los que coincide; vacío si choca por faltarle datos. */
  movimientos: string[];
};

async function totalesDeGastos(desde: string, hasta: string): Promise<GastoACruzar[]> {
  const filas = await db
    .select({
      id: gastos.id,
      fecha: gastos.fecha,
      montoTotal: gastos.montoTotal,
      sumaLineas: sql<number>`coalesce(sum(${gastoItems.precio} * ${gastoItems.cantidad}), 0)`,
      emisor: emisores.nombre,
      emisorId: gastos.emisorId,
      descripciones: sql<string | null>`group_concat(${gastoItems.descripcion}, ' | ')`,
    })
    .from(gastos)
    .innerJoin(emisores, eq(emisores.id, gastos.emisorId))
    .leftJoin(gastoItems, eq(gastoItems.gastoId, gastos.id))
    .where(
      and(
        gte(gastos.fecha, sumarDias(desde, -TOLERANCIA_DIAS)),
        lte(gastos.fecha, sumarDias(hasta, TOLERANCIA_DIAS)),
        noEsCompraEnCuotas
      )
    )
    .groupBy(gastos.id);

  return filas.map((f) => ({
    id: f.id,
    fecha: f.fecha,
    total: Number(f.montoTotal ?? f.sumaLineas),
    emisorId: f.emisorId,
    textos: [f.emisor, f.descripciones ?? ""],
  }));
}

type CandidatoCruce = GastoACruzar;

/**
 * Los gastos que ya corresponden a una línea de otro estado de cuenta: un
 * cobro aparece en un solo estado de cuenta, así que no pueden ser una línea
 * de este. El mismo estado de cuenta subido de nuevo sí los vuelve a cruzar.
 * Es lo que impide tomar la segunda cuota de una compra por la primera.
 */
function gastosDeOtrosEstadosCuenta(estadoCuentaId: number | null): Set<number> {
  const filas = db
    .selectDistinct({ gastoId: movimientosEstadoCuenta.gastoId })
    .from(movimientosEstadoCuenta)
    .where(
      and(
        isNotNull(movimientosEstadoCuenta.gastoId),
        estadoCuentaId === null
          ? undefined
          : ne(movimientosEstadoCuenta.estadoCuentaId, estadoCuentaId)
      )
    )
    .all();
  return new Set(filas.flatMap((f) => (f.gastoId === null ? [] : [f.gastoId])));
}

const SIN_CABECERA: CabeceraAnalisis = {
  banco: null,
  cierre: null,
  vencimiento: null,
  tarjeta: null,
};

export function cabeceraDe(estadoCuentaId: number | null): CabeceraAnalisis {
  if (estadoCuentaId === null) return SIN_CABECERA;
  return (
    db
      .select({
        banco: estadosCuenta.banco,
        cierre: estadosCuenta.cierre,
        vencimiento: estadosCuenta.vencimiento,
        tarjeta: estadosCuenta.tarjeta,
      })
      .from(estadosCuenta)
      .where(eq(estadosCuenta.id, estadoCuentaId))
      .get() ?? SIN_CABECERA
  );
}

/**
 * Los movimientos guardados como JSON (en el borrador o en el registro), sin
 * los que no tienen la forma esperada.
 */
export function leerMovimientosBorrador(json: string): MovimientoEstadoCuenta[] {
  try {
    const crudo: unknown = JSON.parse(json);
    if (!Array.isArray(crudo)) return [];
    return crudo.filter(
      (m): m is MovimientoEstadoCuenta =>
        !!m &&
        typeof m === "object" &&
        typeof m.fecha === "string" &&
        typeof m.descripcion === "string" &&
        typeof m.monto === "number" &&
        (m.moneda === "UYU" || m.moneda === "USD")
    );
  } catch {
    return [];
  }
}

export const ANALISIS_VACIO: AnalisisEstadoCuenta = {
  lineas: [],
  resumen: {
    total: 0,
    directos: 0,
    yaRegistradas: 0,
    faltantes: 0,
    sinCotizacion: 0,
    cuotasDeCompras: 0,
    posiblesDuplicados: 0,
    totalPesos: 0,
  },
  desde: null,
  hasta: null,
  cabecera: SIN_CABECERA,
  cierreSugerido: null,
  descuentos: { cantidad: 0, pesos: 0, usdSinCotizacion: 0 },
  conflictosBandeja: [],
  cuotasEsperadas: [],
  estadoCuentaId: null,
};

async function sumarDescuentos(
  descuentos: MovimientoEstadoCuenta[]
): Promise<DescuentosEstadoCuenta> {
  let pesos = 0;
  let usdSinCotizacion = 0;
  for (const d of descuentos) {
    const monto = Math.abs(d.monto);
    if (d.moneda === "UYU") {
      pesos += monto;
      continue;
    }
    const cotizacion = await obtenerCotizacionCacheada(d.fecha);
    if (cotizacion === null) usdSinCotizacion += monto;
    else pesos += monto * cotizacion;
  }
  return {
    cantidad: descuentos.length,
    pesos: redondearCentavos(pesos),
    usdSinCotizacion: redondearCentavos(usdSinCotizacion),
  };
}

export async function cotejarMovimientos(
  leidos: MovimientoEstadoCuenta[],
  estadoCuentaId: number | null
): Promise<Omit<AnalisisEstadoCuenta, "estadoCuentaId">> {
  const cabecera = cabeceraDe(estadoCuentaId);
  const sugerido = cabecera.cierre ? null : cierreSugerido(leidos);
  const todos = fecharCuotas(leidos, cabecera.cierre);
  const { compras: movimientos, descuentos: negativos } = separarDescuentos(todos);
  const descuentos = await sumarDescuentos(negativos);
  if (!movimientos.length) {
    return { ...ANALISIS_VACIO, descuentos, cabecera, cierreSugerido: sugerido };
  }

  const fechas = movimientos.map((m) => m.fecha).sort();
  const desde = fechas[0];
  const hasta = fechas[fechas.length - 1];
  const fechasCruce = movimientos
    .flatMap((m) => (m.fechaCompra ? [m.fecha, m.fechaCompra] : [m.fecha]))
    .sort();

  const yaAtribuidos = gastosDeOtrosEstadosCuenta(estadoCuentaId);
  const [todasCategorias, todosEmisores, alias, enRango] = await Promise.all([
    db.select().from(categorias),
    db.select().from(emisores),
    db.select().from(emisorAlias),
    totalesDeGastos(fechasCruce[0], fechasCruce[fechasCruce.length - 1]),
  ]);
  const candidatos = enRango.filter((c) => !yaAtribuidos.has(c.id));
  const candidatoPorId = new Map(candidatos.map((c) => [c.id, c]));
  const compras = comprasParaCruce();
  const deCuotas = gastosDeCuotas();

  const categoriaPorNombre = new Map(
    todasCategorias.map((c) => [c.nombre.toLowerCase(), c])
  );
  const emisorPorNombre = new Map(
    todosEmisores.map((e) => [e.nombre.toLowerCase(), e])
  );
  const emisorPorId = new Map(todosEmisores.map((e) => [e.id, e]));
  const emisorPorAlias = new Map(
    alias.flatMap((a) => {
      const emisor = emisorPorId.get(a.emisorId);
      return emisor ? [[a.alias.toLowerCase(), emisor] as const] : [];
    })
  );

  const bases: BaseDeLinea[] = [];
  for (const [indice, mov] of movimientos.entries()) {
    bases.push(
      await baseDeLinea(mov, indice, { categoriaPorNombre, emisorPorNombre, emisorPorAlias })
    );
  }

  const usados = new Set<number>();
  const aCruzar = (base: BaseDeLinea): LineaACruzar | null =>
    base.montoPesos === null
      ? null
      : {
          indice: base.indice,
          fechas: base.fechaCompra ? [base.fecha, base.fechaCompra] : [base.fecha],
          montoPesos: base.montoPesos,
          emisorId: base.emisorId,
          descripcion: base.descripcion,
        };
  const exactos = cruzarExactos(
    bases.flatMap((b) => aCruzar(b) ?? []),
    candidatos,
    usados
  );

  const ctxCuotas = { candidatos, usados, compras, deCuotas, cuotasTomadas: new Set<number>(), tarjeta: cabecera.tarjeta };
  const lineas = bases.map((base): LineaAnalizada => {
    const cruzable = aCruzar(base);
    if (!cruzable) {
      return { ...base, estado: "sin_cotizacion", gastoExistenteId: null, gastoExistente: null };
    }
    const exacto = exactos.get(base.indice);
    if (exacto !== undefined) {
      return {
        ...base,
        estado: "ya_registrada",
        gastoExistenteId: exacto,
        gastoExistente: gastoDeLinea(candidatoPorId.get(exacto)!),
      };
    }

    const cuotaCompra = base.cuota
      ? cuotaDeCompraParaLinea(
          { fechaCompra: base.fechaCompra ?? base.fecha, cuota: base.cuota, montoPesos: cruzable.montoPesos },
          base.emisorId,
          ctxCuotas
        )
      : null;
    if (cuotaCompra) {
      return {
        ...base,
        emisorSugerido: cuotaCompra.emisorNombre,
        emisorId: cuotaCompra.emisorId,
        cuotaCompra,
        estado: "cuota_compra",
        gastoExistenteId: null,
        gastoExistente: null,
      };
    }

    const parecido = gastoParecido(cruzable, candidatos, usados);
    if (parecido) {
      usados.add(parecido.id);
      return {
        ...base,
        estado: "posible_duplicado",
        gastoExistenteId: parecido.id,
        gastoExistente: gastoDeLinea(parecido),
      };
    }

    return {
      ...base,
      estado: base.rubro !== null ? "directo" : "faltante",
      gastoExistenteId: null,
      gastoExistente: null,
    };
  });

  const contar = (estado: EstadoLinea) => lineas.filter((l) => l.estado === estado).length;
  const resumen = {
    total: lineas.length,
    directos: contar("directo"),
    yaRegistradas: contar("ya_registrada"),
    faltantes: contar("faltante"),
    sinCotizacion: contar("sin_cotizacion"),
    cuotasDeCompras: contar("cuota_compra"),
    posiblesDuplicados: contar("posible_duplicado"),
    totalPesos: lineas.reduce((acc, l) => acc + (l.montoPesos ?? 0), 0),
  };

  return {
    lineas,
    resumen,
    desde,
    hasta,
    cabecera,
    cierreSugerido: sugerido,
    descuentos,
    conflictosBandeja: await conflictosConBandeja(lineas, emisorPorId),
    cuotasEsperadas: cuotasEsperadas(
      compras,
      { corte: cabecera.cierre ?? hasta, tarjeta: cabecera.tarjeta },
      lineas.map((l) => ({
        indice: l.indice,
        descripcion: l.descripcion,
        fechaCompra: l.fechaCompra ?? l.fecha,
        montoPesos: l.montoPesos,
        cuota: l.cuota,
        cuotaAsignadaId: l.cuotaCompra?.cuotaId ?? null,
        gastoExistenteId: l.gastoExistenteId,
        ocupada: l.cuotaCompra !== null,
      }))
    ),
  };
}

function gastoDeLinea(gasto: CandidatoCruce): GastoDeLinea {
  return { id: gasto.id, fecha: gasto.fecha, total: gasto.total, comercio: gasto.textos[0] };
}

/**
 * Cruza contra la bandeja sólo los movimientos que se importarían: uno que ya
 * matchea un gasto cargado no va a crear nada, así que no puede duplicar. Un
 * entrante sin total validado (un ticket leído por IA) vale la suma de lo leído.
 */
async function conflictosConBandeja(
  lineas: LineaAnalizada[],
  emisorPorId: Map<number, Emisor>
): Promise<ConflictoConBandeja[]> {
  const entrantes = (await db.select().from(gastosEntrantes)).map((e) => {
    const items = parsearItemsEntrante(e.itemsJson);
    return {
      ...e,
      total:
        e.total ??
        (items.length
          ? redondearCentavos(items.reduce((acc, i) => acc + i.precio, 0))
          : null),
    };
  });
  if (!entrantes.length) return [];

  const importables = lineas.filter(
    (l) => l.estado === "faltante" || l.estado === "directo"
  );
  const conflictos = entrantesEnConflicto(importables, entrantes, {
    dias: TOLERANCIA_DIAS,
    monto: TOLERANCIA_MONTO,
  });

  return conflictos.flatMap((c) => {
    const entrante = entrantes.find((e) => e.id === c.entranteId);
    if (!entrante) return [];
    return [
      {
        entranteId: entrante.id,
        comercio:
          (entrante.emisorId !== null
            ? emisorPorId.get(entrante.emisorId)?.nombre
            : null) ?? entrante.comercio,
        fecha: entrante.fecha,
        total: entrante.total,
        revisable: entrante.estado === "pendiente",
        movimientos: c.movimientos.flatMap((indice) => {
          const linea = lineas.find((l) => l.indice === indice);
          return linea ? [linea.descripcion] : [];
        }),
      },
    ];
  });
}

type BaseDeLinea = Omit<LineaAnalizada, "estado" | "gastoExistenteId" | "gastoExistente">;

/** Lo que es una línea antes de cruzarla: importe en pesos, comercio y categoría sugeridos. */
async function baseDeLinea(
  mov: MovimientoEstadoCuenta,
  indice: number,
  ctx: {
    categoriaPorNombre: Map<string, Categoria>;
    emisorPorNombre: Map<string, Emisor>;
    emisorPorAlias: Map<string, Emisor>;
  }
): Promise<BaseDeLinea> {
  let montoPesos: number | null = mov.monto;
  let cotizacion: number | null = null;
  if (mov.moneda === "USD") {
    cotizacion = await obtenerCotizacionCacheada(mov.fecha);
    montoPesos = cotizacion === null ? null : redondearCentavos(mov.monto * cotizacion);
  }

  const directo = clasificarLinea(
    mov.descripcion,
    mov.moneda === "USD",
    mov.monto
  );
  const nombreCategoria = directo
    ? directo.categoria
    : sugerirCategoriaComercio(mov.descripcion);
  const categoria =
    ctx.categoriaPorNombre.get(nombreCategoria.toLowerCase()) ??
    ctx.categoriaPorNombre.get(CATEGORIA_FALLBACK.toLowerCase()) ??
    null;

  const textoPos = sinCuota(mov.descripcion);
  const porAlias =
    ctx.emisorPorAlias.get(mov.descripcion.toLowerCase()) ??
    ctx.emisorPorAlias.get(textoPos.toLowerCase());
  const nombreEmisor = porAlias?.nombre ?? directo?.emisor ?? textoPos;
  const emisorId =
    porAlias?.id ?? ctx.emisorPorNombre.get(nombreEmisor.toLowerCase())?.id ?? null;

  return {
    indice,
    fecha: mov.fecha,
    fechaCompra: mov.fechaCompra ?? null,
    descripcion: mov.descripcion,
    montoOriginal: mov.monto,
    moneda: mov.moneda,
    montoPesos,
    cuota: cuotaDe(mov.descripcion),
    cuotaCompra: null,
    cotizacion,
    emisorSugerido: nombreEmisor,
    emisorId,
    emisorDesdeTexto: !porAlias && nombreEmisor === textoPos,
    categoriaSugerida: categoria?.nombre ?? nombreCategoria,
    categoriaId: categoria?.id ?? null,
    rubro: directo?.rubro ?? null,
  };
}

/**
 * La compra en cuotas de la que una línea `CUOTA n/m` es cuota: primero una
 * registrada (`cuotaParaLinea`); si no hay, un gasto común de la fecha de
 * compra que parece la compra entera, que al importar se convierte.
 */
function cuotaDeCompraParaLinea(
  linea: { fechaCompra: string; cuota: Cuota; montoPesos: number },
  emisorIdLinea: number | null,
  ctx: {
    compras: CompraParaCruce[];
    candidatos: CandidatoCruce[];
    usados: Set<number>;
    deCuotas: Set<number>;
    cuotasTomadas: Set<number>;
    tarjeta: string | null;
  }
): CuotaDeCompraEnLinea | null {
  const registrada = cuotaParaLinea(linea, ctx.compras, ctx.tarjeta, ctx.cuotasTomadas);
  if (registrada) {
    ctx.cuotasTomadas.add(registrada.cuota.id);
    return {
      cuotaId: registrada.cuota.id,
      compraGastoId: registrada.compra.gastoId,
      emisorId: registrada.compra.emisorId,
      emisorNombre: registrada.compra.emisorNombre,
      fechaCompra: registrada.compra.fecha,
      numero: registrada.cuota.numero,
      cantidad: registrada.compra.cantidad,
      importeCalculado: registrada.cuota.importeCalculado,
      nueva: null,
    };
  }

  for (const gasto of ctx.candidatos) {
    if (ctx.usados.has(gasto.id) || ctx.deCuotas.has(gasto.id)) continue;
    const parecida = pareceCompraEntera(
      {
        fecha: gasto.fecha,
        total: Number(gasto.total),
        mismoComercio: emisorIdLinea !== null && emisorIdLinea === gasto.emisorId,
      },
      linea
    );
    if (!parecida) continue;
    ctx.usados.add(gasto.id);
    return {
      cuotaId: null,
      compraGastoId: gasto.id,
      emisorId: gasto.emisorId,
      emisorNombre: gasto.textos[0],
      fechaCompra: gasto.fecha,
      numero: linea.cuota.numero,
      cantidad: linea.cuota.total,
      importeCalculado: null,
      nueva: { total: Number(gasto.total), interesPct: parecida.interesPct },
    };
  }
  return null;
}
