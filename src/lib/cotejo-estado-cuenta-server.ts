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
  cuotaCompatible,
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

const TOLERANCIA_MONTO = 2;

const TOLERANCIA_DIAS = 1;

type EstadoLinea =
  | "directo"
  | "ya_registrada"
  | "faltante"
  | "sin_cotizacion"
  | "cuota_compra";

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
  gastoExistenteId: number | null;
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
    totalPesos: number;
  };
  desde: string | null;
  hasta: string | null;
  gastosEnRango: number;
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

async function totalesDeGastos(desde: string, hasta: string) {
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
    total: f.montoTotal ?? f.sumaLineas,
    emisorId: f.emisorId,
    textos: [f.emisor, f.descripciones ?? ""],
  }));
}

type CandidatoCruce = Awaited<ReturnType<typeof totalesDeGastos>>[number];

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

export function cabeceraDe(estadoCuentaId: number | null): {
  cierre: string | null;
  tarjeta: string | null;
} {
  if (estadoCuentaId === null) return { cierre: null, tarjeta: null };
  return (
    db
      .select({ cierre: estadosCuenta.cierre, tarjeta: estadosCuenta.tarjeta })
      .from(estadosCuenta)
      .where(eq(estadosCuenta.id, estadoCuentaId))
      .get() ?? { cierre: null, tarjeta: null }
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
    totalPesos: 0,
  },
  desde: null,
  hasta: null,
  gastosEnRango: 0,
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
  const todos = fecharCuotas(leidos, cabecera.cierre);
  const { compras: movimientos, descuentos: negativos } = separarDescuentos(todos);
  const descuentos = await sumarDescuentos(negativos);
  if (!movimientos.length) return { ...ANALISIS_VACIO, descuentos };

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

  const usados = new Set<number>();
  const cuotasTomadas = new Set<number>();

  const lineas: LineaAnalizada[] = [];

  for (const [indice, mov] of movimientos.entries()) {
    const linea = await analizarMovimiento(mov, indice, {
      categoriaPorNombre,
      emisorPorNombre,
      emisorPorAlias,
      candidatos,
      usados,
      compras,
      deCuotas,
      cuotasTomadas,
      tarjeta: cabecera.tarjeta,
    });
    lineas.push(linea);
  }

  const resumen = {
    total: lineas.length,
    directos: lineas.filter((l) => l.estado === "directo").length,
    yaRegistradas: lineas.filter((l) => l.estado === "ya_registrada").length,
    faltantes: lineas.filter((l) => l.estado === "faltante").length,
    sinCotizacion: lineas.filter((l) => l.estado === "sin_cotizacion").length,
    cuotasDeCompras: lineas.filter((l) => l.estado === "cuota_compra").length,
    totalPesos: lineas.reduce((acc, l) => acc + (l.montoPesos ?? 0), 0),
  };

  return {
    lineas,
    resumen,
    desde,
    hasta,
    gastosEnRango: candidatos.filter(
      (c) =>
        c.fecha >= sumarDias(desde, -TOLERANCIA_DIAS) &&
        c.fecha <= sumarDias(hasta, TOLERANCIA_DIAS)
    ).length,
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

async function analizarMovimiento(
  mov: MovimientoEstadoCuenta,
  indice: number,
  ctx: {
    categoriaPorNombre: Map<string, Categoria>;
    emisorPorNombre: Map<string, Emisor>;
    emisorPorAlias: Map<string, Emisor>;
    candidatos: CandidatoCruce[];
    usados: Set<number>;
    compras: CompraParaCruce[];
    deCuotas: Set<number>;
    cuotasTomadas: Set<number>;
    tarjeta: string | null;
  }
): Promise<LineaAnalizada> {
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

  const base = {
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

  if (montoPesos === null) {
    return { ...base, estado: "sin_cotizacion", gastoExistenteId: null };
  }

  const matchea = (c: CandidatoCruce) =>
    !ctx.usados.has(c.id) &&
    Math.abs(Number(c.total) - montoPesos) <= TOLERANCIA_MONTO &&
    cuotaCompatible(mov.descripcion, c.textos);
  const fechas = mov.fechaCompra ? [mov.fecha, mov.fechaCompra] : [mov.fecha];

  const match =
    ctx.candidatos.find((c) => matchea(c) && fechas.includes(c.fecha)) ??
    ctx.candidatos.find(
      (c) =>
        matchea(c) &&
        fechas.some(
          (f) =>
            c.fecha >= sumarDias(f, -TOLERANCIA_DIAS) &&
            c.fecha <= sumarDias(f, TOLERANCIA_DIAS)
        )
    );

  if (match) {
    ctx.usados.add(match.id);
    return { ...base, estado: "ya_registrada", gastoExistenteId: match.id };
  }

  const cuotaCompra = base.cuota
    ? cuotaDeCompraParaLinea(
        { fechaCompra: mov.fechaCompra ?? mov.fecha, cuota: base.cuota, montoPesos },
        emisorId,
        ctx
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
    };
  }

  if (directo) {
    return { ...base, estado: "directo", gastoExistenteId: null };
  }

  return { ...base, estado: "faltante", gastoExistenteId: null };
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
