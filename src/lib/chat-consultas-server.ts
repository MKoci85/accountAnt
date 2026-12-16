import "server-only";

import { and, asc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  categorias,
  comprasEnCuotas,
  cuotasCompra,
  emisores,
  gastoItems,
  gastos,
  gastosFijos,
  itemsAliasTicket,
  itemsCatalogo,
} from "@/db/schema";
import { gastosDeCuotas } from "@/lib/compras-cuotas-server";
import { leerAjuste } from "@/lib/config-server";
import { normalizarTextoComparable } from "@/lib/duplicados";
import { diaDeLaSemana, diasEntre, sumarDias, sumarMeses } from "@/lib/fechas";
import { redondearCentavos } from "@/lib/formato";
import {
  fechaLimiteVentanaPrecio,
  normalizarUnidad,
  type UnidadMedida,
} from "@/lib/precios-referencia";
import {
  itemsConSobreprecio,
  obtenerLineas,
  obtenerLineasConSobreprecio,
  obtenerReferenciasPrecio,
  precioReferenciaComparable,
  referenciaDe,
  totalesDeLineas,
  type LineaConSobreprecio,
  type LineaPlana,
} from "@/lib/reportes-server";
import {
  DIAS_PRECIO_DESACTUALIZADO,
  efectosVariacion,
  esHabitual,
  MAX_COMERCIOS_POR_ITEM,
  MAX_FILAS_BUSQUEDA,
  MAX_FILAS_RANKING,
  MAX_FILAS_VARIACION,
  MAX_GRUPOS_RESUMEN,
  MESES_BASE_VARIACION,
  lunesDeLaSemana,
  validarBuscar,
  validarCompras,
  validarCompromisos,
  validarPreciosItem,
  validarResumenGasto,
  validarSobreprecio,
  validarVariacionMes,
  type Agregado,
  type FiltrosConsulta,
  type ParametrosBuscar,
  type ParametrosCompras,
  type ParametrosCompromisos,
  type ParametrosPreciosItem,
  type ParametrosResumenGasto,
  type ParametrosSobreprecio,
  type ParametrosVariacionMes,
  type PeriodoResuelto,
} from "@/lib/chat-herramientas";
import type { Consulta } from "@/lib/chat-ia";

const DIAS_POR_MES = 30.44;

/**
 * @property respuesta lo que se le devuelve al modelo como `functionResponse`
 * @property consulta lo que se le muestra al usuario; `null` si la consulta falló
 */
export type ResultadoHerramienta = {
  respuesta: Record<string, unknown>;
  consulta: Consulta | null;
};

/**
 * Valida y ejecuta una herramienta pedida por el modelo. Nunca lanza: un
 * parámetro inválido o un error de la consulta vuelven como `{ error }`, para
 * que el modelo lo lea y el turno siga.
 * @param nombre nombre de la herramienta
 * @param args argumentos tal como los mandó el modelo
 * @param hoy fecha ISO de hoy
 */
export async function ejecutarHerramienta(
  nombre: string,
  args: unknown,
  hoy: string,
): Promise<ResultadoHerramienta> {
  try {
    switch (nombre) {
      case "buscar": {
        const v = validarBuscar(args);
        return v.ok ? buscar(v.valor, hoy) : fallo(v.error, hoy);
      }
      case "precios_item": {
        const v = validarPreciosItem(args);
        return v.ok ? await preciosItem(v.valor, hoy) : fallo(v.error, hoy);
      }
      case "variacion_mes": {
        const v = validarVariacionMes(args, hoy);
        return v.ok ? await variacionMes(v.valor, hoy) : fallo(v.error, hoy);
      }
      case "resumen_gasto": {
        const v = validarResumenGasto(args, hoy);
        return v.ok ? await resumenGasto(v.valor, hoy) : fallo(v.error, hoy);
      }
      case "sobreprecio": {
        const v = validarSobreprecio(args, hoy);
        return v.ok ? await sobreprecio(v.valor, hoy) : fallo(v.error, hoy);
      }
      case "compras": {
        const v = validarCompras(args, hoy);
        return v.ok ? await compras(v.valor, hoy) : fallo(v.error, hoy);
      }
      case "compromisos": {
        const v = validarCompromisos(args, hoy);
        return v.ok ? compromisos(v.valor, hoy) : fallo(v.error, hoy);
      }
      default:
        return fallo(`No existe la herramienta "${nombre}".`, hoy);
    }
  } catch (e) {
    console.error(`Falló la herramienta ${nombre} del chat`, e);
    return fallo("La consulta falló en el servidor.", hoy);
  }
}

function fallo(error: string, hoy: string): ResultadoHerramienta {
  return { respuesta: { hoy, error }, consulta: null };
}

function buscar(p: ParametrosBuscar, hoy: string): ResultadoHerramienta {
  const palabras = normalizarTextoComparable(p.texto).split(" ").filter(Boolean);
  const coincide = (...textos: (string | null | undefined)[]) => {
    const pajar = normalizarTextoComparable(textos.filter(Boolean).join(" "));
    return palabras.every((palabra) => pajar.includes(palabra));
  };
  const excluidos = gastosDeCuotas();
  const quiere = (tipo: ParametrosBuscar["tipos"][number]) =>
    p.tipos.includes(tipo);

  const respuesta: Record<string, unknown> = { hoy, texto: p.texto };
  const totales: Record<string, number> = {};
  let recortado = false;
  const recortar = <T>(tipo: string, filas: T[]): T[] => {
    totales[tipo] = filas.length;
    if (filas.length > MAX_FILAS_BUSQUEDA) recortado = true;
    return filas.slice(0, MAX_FILAS_BUSQUEDA);
  };

  if (quiere("items")) {
    const alias = new Map<number, string[]>();
    for (const a of db
      .select({ itemId: itemsAliasTicket.itemCatalogoId, texto: itemsAliasTicket.texto })
      .from(itemsAliasTicket)
      .all()) {
      alias.set(a.itemId, [...(alias.get(a.itemId) ?? []), a.texto]);
    }
    const candidatos = db
      .select({
        id: itemsCatalogo.id,
        nombre: itemsCatalogo.nombre,
        marca: itemsCatalogo.marca,
        tamano: itemsCatalogo.tamano,
        unidad: itemsCatalogo.unidad,
        categoria: categorias.nombre,
      })
      .from(itemsCatalogo)
      .innerJoin(categorias, eq(categorias.id, itemsCatalogo.categoriaId))
      .all()
      .filter((i) => coincide(i.nombre, i.marca, i.tamano, ...(alias.get(i.id) ?? [])));
    const compras = comprasPor(
      candidatos.length === 0
        ? []
        : db
            .select({
              clave: gastoItems.itemCatalogoId,
              gastoId: gastos.id,
              fecha: gastos.fecha,
            })
            .from(gastoItems)
            .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
            .where(inArray(gastoItems.itemCatalogoId, candidatos.map((i) => i.id)))
            .all(),
      excluidos,
    );
    respuesta.items = recortar(
      "items",
      candidatos
        .map((i) => ({
          id: i.id,
          nombre: i.nombre,
          marca: i.marca,
          tamano: i.tamano,
          unidad: i.unidad,
          categoria: i.categoria,
          compras: compras.get(i.id)?.compras ?? 0,
          ultimaCompra: compras.get(i.id)?.ultima ?? null,
        }))
        .sort(porCompras),
    );
  }

  if (quiere("categorias")) {
    const candidatas = db
      .select({ id: categorias.id, nombre: categorias.nombre })
      .from(categorias)
      .all()
      .filter((c) => coincide(c.nombre));
    const compras = comprasPor(
      candidatas.length === 0
        ? []
        : db
            .select({
              clave: gastoItems.categoriaId,
              gastoId: gastos.id,
              fecha: gastos.fecha,
            })
            .from(gastoItems)
            .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
            .where(inArray(gastoItems.categoriaId, candidatas.map((c) => c.id)))
            .all(),
      excluidos,
    );
    respuesta.categorias = recortar(
      "categorias",
      candidatas
        .map((c) => ({
          id: c.id,
          nombre: c.nombre,
          compras: compras.get(c.id)?.compras ?? 0,
          ultimaCompra: compras.get(c.id)?.ultima ?? null,
        }))
        .sort(porCompras),
    );
  }

  if (quiere("comercios")) {
    const candidatos = db
      .select({ id: emisores.id, nombre: emisores.nombre })
      .from(emisores)
      .all()
      .filter((e) => coincide(e.nombre));
    const compras = comprasPor(
      candidatos.length === 0
        ? []
        : db
            .select({ clave: gastos.emisorId, gastoId: gastos.id, fecha: gastos.fecha })
            .from(gastos)
            .where(inArray(gastos.emisorId, candidatos.map((e) => e.id)))
            .all(),
      excluidos,
    );
    respuesta.comercios = recortar(
      "comercios",
      candidatos
        .map((e) => ({
          id: e.id,
          nombre: e.nombre,
          compras: compras.get(e.id)?.compras ?? 0,
          ultimaCompra: compras.get(e.id)?.ultima ?? null,
        }))
        .sort(porCompras),
    );
  }

  if (quiere("textoLibre")) {
    const grupos = new Map<
      string,
      { descripcion: string; gastos: Set<number>; ultima: string }
    >();
    for (const l of db
      .select({
        descripcion: gastoItems.descripcion,
        gastoId: gastos.id,
        fecha: gastos.fecha,
      })
      .from(gastoItems)
      .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
      .where(and(isNull(gastoItems.itemCatalogoId), isNotNull(gastoItems.descripcion)))
      .all()) {
      if (!l.descripcion || excluidos.has(l.gastoId) || !coincide(l.descripcion)) continue;
      const clave = normalizarTextoComparable(l.descripcion);
      const g = grupos.get(clave) ?? {
        descripcion: l.descripcion,
        gastos: new Set<number>(),
        ultima: l.fecha,
      };
      g.gastos.add(l.gastoId);
      if (l.fecha >= g.ultima) {
        g.ultima = l.fecha;
        g.descripcion = l.descripcion;
      }
      grupos.set(clave, g);
    }
    respuesta.textoLibre = recortar(
      "textoLibre",
      [...grupos.values()]
        .map((g) => ({
          descripcion: g.descripcion,
          compras: g.gastos.size,
          ultimaCompra: g.ultima,
        }))
        .sort(porCompras),
    );
  }

  const encontrados = Object.values(totales).reduce((a, b) => a + b, 0);
  const aclaraciones: string[] = [];
  if (encontrados === 0) {
    aclaraciones.push(
      `No hay coincidencias para "${p.texto}". Puede estar escrito de otra forma: probá con menos palabras o con otra.`,
    );
  }
  if (recortado) {
    aclaraciones.push(
      `Hay más de ${MAX_FILAS_BUSQUEDA} coincidencias en algún tipo: se muestran las más compradas. Los totales reales están en \`totales\`.`,
    );
  }
  if (totales.textoLibre) {
    aclaraciones.push(
      "Las líneas en texto libre no están asociadas a un ítem del catálogo: no tienen historial de precio.",
    );
  }

  return {
    respuesta: { ...respuesta, totales, recortado, aclaraciones },
    consulta: {
      herramienta: "buscar",
      parametros: p,
      resumen: `buscó "${p.texto}": ${resumenTotales(totales)}`,
    },
  };
}

function comprasPor(
  filas: { clave: number | null; gastoId: number; fecha: string }[],
  excluidos: Set<number>,
): Map<number, { compras: number; ultima: string }> {
  const porClave = new Map<number, { gastos: Set<number>; ultima: string }>();
  for (const f of filas) {
    if (f.clave === null || excluidos.has(f.gastoId)) continue;
    const g = porClave.get(f.clave) ?? { gastos: new Set<number>(), ultima: f.fecha };
    g.gastos.add(f.gastoId);
    if (f.fecha > g.ultima) g.ultima = f.fecha;
    porClave.set(f.clave, g);
  }
  return new Map(
    [...porClave].map(([clave, g]) => [clave, { compras: g.gastos.size, ultima: g.ultima }]),
  );
}

function porCompras(a: { compras: number }, b: { compras: number }) {
  return b.compras - a.compras;
}

function resumenTotales(totales: Record<string, number>) {
  const nombres: Record<string, [string, string]> = {
    items: ["ítem", "ítems"],
    categorias: ["categoría", "categorías"],
    comercios: ["comercio", "comercios"],
    textoLibre: ["línea en texto libre", "líneas en texto libre"],
  };
  const partes = Object.entries(totales)
    .filter(([, n]) => n > 0)
    .map(([tipo, n]) => `${n} ${nombres[tipo][n === 1 ? 0 : 1]}`);
  return partes.length > 0 ? partes.join(", ") : "sin coincidencias";
}

type LineaPrecio = {
  gastoItemId: number;
  itemId: number;
  gastoId: number;
  fecha: string;
  emisorId: number;
  emisorNombre: string;
  cantidad: number;
  unidad: UnidadMedida;
  precio: number;
  esOferta: boolean;
  esPesoDesconocido: boolean;
};

async function preciosItem(
  p: ParametrosPreciosItem,
  hoy: string,
): Promise<ResultadoHerramienta> {
  const items = db
    .select({
      id: itemsCatalogo.id,
      nombre: itemsCatalogo.nombre,
      marca: itemsCatalogo.marca,
      tamano: itemsCatalogo.tamano,
    })
    .from(itemsCatalogo)
    .where(inArray(itemsCatalogo.id, p.itemIds))
    .all();
  if (items.length === 0) {
    return fallo(
      "Ninguno de esos ids es un ítem del catálogo. Obtenelos con `buscar`.",
      hoy,
    );
  }

  const ventanaMeses = await leerAjuste("ventanaMesesReferencia");
  const margen = await leerAjuste("margenSobreprecioPeso");
  const fechaLimite = fechaLimiteVentanaPrecio(hoy, ventanaMeses);
  const referencias = await obtenerReferenciasPrecio();
  const excluidos = gastosDeCuotas();

  const condiciones = [inArray(gastoItems.itemCatalogoId, items.map((i) => i.id))];
  if (p.historia === "ventana") condiciones.push(gte(gastos.fecha, fechaLimite));
  const todas = db
    .select({
      gastoItemId: gastoItems.id,
      itemId: gastoItems.itemCatalogoId,
      gastoId: gastos.id,
      fecha: gastos.fecha,
      emisorId: emisores.id,
      emisorNombre: emisores.nombre,
      cantidad: gastoItems.cantidad,
      unidad: gastoItems.unidad,
      precio: gastoItems.precio,
      esOferta: gastoItems.esOferta,
      esPesoDesconocido: gastoItems.esPesoDesconocido,
    })
    .from(gastoItems)
    .innerJoin(gastos, eq(gastos.id, gastoItems.gastoId))
    .innerJoin(emisores, eq(emisores.id, gastos.emisorId))
    .where(and(...condiciones))
    .all();

  const comprasEnCuotas = new Set(
    todas.filter((l) => excluidos.has(l.gastoId)).map((l) => l.gastoId),
  ).size;
  const lineas: LineaPrecio[] = todas
    .filter((l) => !excluidos.has(l.gastoId))
    .map((l) => ({ ...l, itemId: l.itemId!, unidad: normalizarUnidad(l.unidad) }));

  const grupos = new Map<string, LineaPrecio[]>();
  for (const l of lineas) {
    const clave = `${l.itemId}|${l.unidad}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), l]);
  }

  const etiquetaItem = new Map(
    items.map((i) => [i.id, [i.nombre, i.marca, i.tamano].filter(Boolean).join(" ")]),
  );
  const tamanoItem = new Map(items.map((i) => [i.id, i.tamano]));
  let hayDesactualizados = false;
  let hayOfertas = false;
  let hayRecortes = false;
  let comprasSinPeso = 0;

  const resultadoItems = [...grupos.values()].map((grupo) => {
    const { itemId, unidad } = grupo[0];
    const conPrecio = grupo.filter((l) => !l.esPesoDesconocido);
    comprasSinPeso += new Set(
      grupo.filter((l) => l.esPesoDesconocido).map((l) => l.gastoId),
    ).size;

    const porComercio = new Map<number, LineaPrecio[]>();
    for (const l of grupo) {
      porComercio.set(l.emisorId, [...(porComercio.get(l.emisorId) ?? []), l]);
    }
    const comercios = [...porComercio.values()]
      .map((ls) => {
        const precios = ls.filter((l) => !l.esPesoDesconocido);
        const ultimo = masReciente(precios);
        const ultimaCompra = masReciente(ls)!;
        const sinOferta = precios.filter((l) => !l.esOferta);
        const dias = diasEntre(ultimaCompra.fecha, hoy);
        if (ultimo && diasEntre(ultimo.fecha, hoy) > DIAS_PRECIO_DESACTUALIZADO) {
          hayDesactualizados = true;
        }
        if (ultimo?.esOferta) hayOfertas = true;
        return {
          comercio: ls[0].emisorNombre,
          ultimoPrecio: ultimo ? redondearCentavos(ultimo.precio) : null,
          fechaUltimoPrecio: ultimo?.fecha ?? null,
          ultimoFueOferta: ultimo?.esOferta ?? false,
          posiblementeDesactualizado: ultimo
            ? diasEntre(ultimo.fecha, hoy) > DIAS_PRECIO_DESACTUALIZADO
            : false,
          minimoSinOfertas: minimo(sinOferta),
          minimoConOfertas: minimo(precios),
          maximo: precios.length
            ? redondearCentavos(Math.max(...precios.map((l) => l.precio)))
            : null,
          compras: new Set(ls.map((l) => l.gastoId)).size,
          diasDesdeUltimaCompra: dias,
        };
      })
      .sort(
        (a, b) =>
          (a.ultimoPrecio ?? Number.POSITIVE_INFINITY) -
          (b.ultimoPrecio ?? Number.POSITIVE_INFINITY),
      );
    if (comercios.length > MAX_COMERCIOS_POR_ITEM) hayRecortes = true;

    const referencia = referenciaDe(referencias, itemId, unidad);
    const ultimo = masReciente(conPrecio);
    const comprasConPrecio = new Set(conPrecio.map((l) => l.gastoId)).size;
    const cantidadPorCompra =
      comprasConPrecio > 0
        ? conPrecio.reduce((acc, l) => acc + l.cantidad, 0) / comprasConPrecio
        : 0;
    const ahorroPorCompra =
      referencia && ultimo
        ? redondearCentavos(
            Math.max(0, ultimo.precio - precioReferenciaComparable(referencia, margen)) *
              cantidadPorCompra,
          )
        : null;
    const enVentana = grupo.filter((l) => l.fecha >= fechaLimite);
    const primera = enVentana.reduce<string | null>(
      (min, l) => (min === null || l.fecha < min ? l.fecha : min),
      null,
    );
    const comprasPorMes =
      primera === null
        ? 0
        : Math.round(
            (new Set(enVentana.map((l) => l.gastoId)).size /
              Math.max(1, diasEntre(primera, hoy) / DIAS_POR_MES)) *
              10,
          ) / 10;

    return {
      itemId,
      item: etiquetaItem.get(itemId),
      unidad,
      precioEs: unidad === "un" ? "por pieza" : `por ${unidad === "kg" ? "kilo" : "litro"}`,
      compras: new Set(grupo.map((l) => l.gastoId)).size,
      referencia: referencia
        ? {
            precio: redondearCentavos(referencia.minimo),
            comercio: referencia.emisorNombre,
          }
        : null,
      ahorroPorCompra,
      comprasPorMes,
      ahorroPorMes:
        ahorroPorCompra === null ? null : redondearCentavos(ahorroPorCompra * comprasPorMes),
      comercios: comercios.slice(0, MAX_COMERCIOS_POR_ITEM),
    };
  });

  const rankings: Record<string, unknown> = {};
  const aclaraciones: string[] = [];
  for (const unidad of ["un", "kg", "L"] as UnidadMedida[]) {
    const filas = resultadoItems
      .filter((i) => i.unidad === unidad)
      .flatMap((i) =>
        i.comercios
          .filter((c) => c.ultimoPrecio !== null)
          .map((c) => ({
            itemId: i.itemId,
            item: i.item,
            comercio: c.comercio,
            ultimoPrecio: c.ultimoPrecio!,
            fecha: c.fechaUltimoPrecio,
            fueOferta: c.ultimoFueOferta,
          })),
      )
      .sort((a, b) => a.ultimoPrecio - b.ultimoPrecio);
    if (filas.length === 0) continue;
    if (filas.length > MAX_FILAS_RANKING) hayRecortes = true;
    rankings[unidad] = filas.slice(0, MAX_FILAS_RANKING);
    const tamanos = new Set(
      filas.map((f) => normalizarTextoComparable(tamanoItem.get(f.itemId))),
    );
    if (unidad === "un" && tamanos.size > 1) {
      aclaraciones.push(
        'En el ranking "un" hay ítems de distinto tamaño (o sin tamaño cargado): su precio por pieza no es comparable directamente.',
      );
    }
  }

  const sinCompras = items.filter(
    (i) => !resultadoItems.some((r) => r.itemId === i.id),
  );
  const faltan = p.itemIds.filter((id) => !items.some((i) => i.id === id));

  aclaraciones.push(
    p.historia === "ventana"
      ? `Se consideran las compras desde el ${fechaLimite} (la ventana de ${ventanaMeses} meses de la app).`
      : "Se considera toda la historia de compras.",
  );
  aclaraciones.push(
    "Sólo hay precios de los comercios donde se compró cada ítem: de los demás no hay datos.",
  );
  aclaraciones.push(
    `ahorroPorCompra es lo que se habría ahorrado en la última compra pagando la referencia, con la cantidad promedio de una compra; comprasPorMes y ahorroPorMes se calculan sobre la ventana de ${ventanaMeses} meses.`,
  );
  if (hayOfertas) {
    aclaraciones.push(
      "Algunos últimos precios se pagaron en oferta (ultimoFueOferta): la referencia no cuenta ofertas.",
    );
  }
  if (hayDesactualizados) {
    aclaraciones.push(
      `Los precios con posiblementeDesactualizado son de hace más de ${DIAS_PRECIO_DESACTUALIZADO} días y pueden haber cambiado.`,
    );
  }
  if (comprasSinPeso > 0) {
    aclaraciones.push(
      `${comprasSinPeso} ${comprasSinPeso === 1 ? "compra tiene" : "compras tienen"} peso desconocido: cuentan como compra pero no tienen precio por kilo.`,
    );
  }
  if (comprasEnCuotas > 0) {
    aclaraciones.push(
      `Se excluyeron ${comprasEnCuotas} ${comprasEnCuotas === 1 ? "gasto" : "gastos"} en cuotas o de cuotas.`,
    );
  }
  if (sinCompras.length > 0) {
    aclaraciones.push(
      `Sin compras en el período: ${sinCompras.map((i) => etiquetaItem.get(i.id)).join(", ")}.`,
    );
  }
  if (faltan.length > 0) {
    aclaraciones.push(`Estos ids no son ítems del catálogo: ${faltan.join(", ")}.`);
  }
  if (hayRecortes) {
    aclaraciones.push(
      `Las listas se recortaron: hasta ${MAX_COMERCIOS_POR_ITEM} comercios por ítem y ${MAX_FILAS_RANKING} filas por ranking, los más baratos primero.`,
    );
  }

  const nombres = items.map((i) => etiquetaItem.get(i.id));
  return {
    respuesta: {
      hoy,
      desde: p.historia === "ventana" ? fechaLimite : null,
      ranking: rankings,
      items: resultadoItems,
      recortado: hayRecortes,
      aclaraciones,
    },
    consulta: {
      herramienta: "precios_item",
      parametros: p,
      resumen: `precios de ${items.length === 1 ? "1 ítem" : `${items.length} ítems`} (${
        nombres.length > 3 ? `${nombres.slice(0, 3).join(", ")} y ${nombres.length - 3} más` : nombres.join(", ")
      })`,
    },
  };
}

function masReciente<T extends { fecha: string; gastoItemId: number }>(
  lineas: T[],
): T | undefined {
  return lineas.reduce<T | undefined>(
    (max, l) =>
      !max ||
      l.fecha > max.fecha ||
      (l.fecha === max.fecha && l.gastoItemId > max.gastoItemId)
        ? l
        : max,
    undefined,
  );
}

function minimo(lineas: { precio: number }[]): number | null {
  return lineas.length
    ? redondearCentavos(Math.min(...lineas.map((l) => l.precio)))
    : null;
}

type LadoVariacion = { gastos: Set<number>; unidades: number; gastado: number };

type GrupoVariacion = {
  etiqueta: string;
  unidad: UnidadMedida;
  categoria: string;
  mes: LadoVariacion;
  base: LadoVariacion;
  mesesBase: Set<string>;
  comerciosMes: Set<string>;
  comerciosBase: Set<string>;
  ofertaEnMes: boolean;
};

function ladoVacio(): LadoVariacion {
  return { gastos: new Set(), unidades: 0, gastado: 0 };
}

function agregado(lado: LadoVariacion): Agregado {
  return { compras: lado.gastos.size, unidades: lado.unidades, gastado: lado.gastado };
}

async function variacionMes(
  p: ParametrosVariacionMes,
  hoy: string,
): Promise<ResultadoHerramienta> {
  const lineas: LineaPlana[] = await obtenerLineas({
    desde: p.base.desde,
    hasta: p.mes.hasta,
    ...(p.categoriaIds.length > 0 ? { categoriaIds: p.categoriaIds } : {}),
  });
  const deCuotas = gastosDeCuotas();
  const r = redondearCentavos;

  const cuotas = { mes: 0, base: 0 };
  const pesoDesconocido = { mes: 0, base: 0 };
  const conPesoDesconocido = new Set<string>();
  const textoLibre = new Map<string, { mes: number; base: number }>();
  const grupos = new Map<string, GrupoVariacion>();
  let totalMes = 0;
  let totalBase = 0;

  for (const l of lineas) {
    const delMes = l.fecha >= p.mes.desde;
    if (deCuotas.has(l.gastoId)) {
      if (delMes) cuotas.mes += l.total;
      else cuotas.base += l.total;
      continue;
    }
    if (delMes) totalMes += l.total;
    else totalBase += l.total;
    if (l.itemCatalogoId === null) {
      const t = textoLibre.get(l.categoriaNombre) ?? { mes: 0, base: 0 };
      if (delMes) t.mes += l.total;
      else t.base += l.total;
      textoLibre.set(l.categoriaNombre, t);
      continue;
    }
    const clave = `${l.itemCatalogoId}|${l.unidad}`;
    if (l.esPesoDesconocido) {
      if (delMes) pesoDesconocido.mes += l.total;
      else pesoDesconocido.base += l.total;
      conPesoDesconocido.add(clave);
      continue;
    }
    const g = grupos.get(clave) ?? {
      etiqueta: [l.itemNombre, l.itemMarca, l.itemTamano].filter(Boolean).join(" "),
      unidad: l.unidad,
      categoria: l.categoriaNombre,
      mes: ladoVacio(),
      base: ladoVacio(),
      mesesBase: new Set<string>(),
      comerciosMes: new Set<string>(),
      comerciosBase: new Set<string>(),
      ofertaEnMes: false,
    };
    const lado = delMes ? g.mes : g.base;
    lado.gastos.add(l.gastoId);
    lado.unidades += l.cantidad;
    lado.gastado += l.total;
    if (delMes) {
      g.comerciosMes.add(l.emisorNombre);
      if (l.esOferta) g.ofertaEnMes = true;
    } else {
      g.mesesBase.add(l.fecha.slice(0, 7));
      g.comerciosBase.add(l.emisorNombre);
    }
    grupos.set(clave, g);
  }

  const resumen = {
    habitualesPorPrecio: 0,
    habitualesPorCantidadDeCompras: 0,
    habitualesPorUnidadesPorCompra: 0,
    habitualesNoComprados: 0,
    noHabituales: 0,
  };
  const aumentos = [];
  const bajas = [];
  const noHabituales = [];

  for (const [clave, g] of grupos) {
    const itemId = Number(clave.split("|")[0]);
    if (esHabitual(g.mesesBase, p.base.meses)) {
      const e = efectosVariacion(agregado(g.mes), agregado(g.base), MESES_BASE_VARIACION);
      const noComprado = e.mes.compras === 0;
      if (noComprado) {
        resumen.habitualesNoComprados += e.diferencia;
      } else {
        resumen.habitualesPorPrecio += e.efectos.precio;
        resumen.habitualesPorCantidadDeCompras += e.efectos.cantidadDeCompras;
        resumen.habitualesPorUnidadesPorCompra += e.efectos.unidadesPorCompra;
      }
      if (e.diferencia === 0) continue;
      const aclaraciones: string[] = [];
      if (g.ofertaEnMes) aclaraciones.push("Hubo compras en oferta en el mes.");
      const comerciosNuevos = [...g.comerciosMes].filter((c) => !g.comerciosBase.has(c));
      if (comerciosNuevos.length > 0) {
        aclaraciones.push(
          `En el mes compró en ${comerciosNuevos.join(", ")}, donde no había comprado en la base.`,
        );
      }
      if (conPesoDesconocido.has(clave)) {
        aclaraciones.push(
          "Tiene compras con peso desconocido: van en el renglón de peso desconocido, no en estos números.",
        );
      }
      const fila = {
        itemId,
        item: g.etiqueta,
        unidad: g.unidad,
        categoria: g.categoria,
        ...e,
        ...(noComprado ? { noCompradoEnElMes: true } : {}),
        aclaraciones,
      };
      if (e.diferencia > 0) aumentos.push(fila);
      else bajas.push(fila);
    } else {
      const gastadoMes = r(g.mes.gastado);
      const gastadoBase = r(g.base.gastado / MESES_BASE_VARIACION);
      resumen.noHabituales += gastadoMes - gastadoBase;
      if (g.mes.gastos.size > 0) {
        noHabituales.push({
          itemId,
          item: g.etiqueta,
          unidad: g.unidad,
          categoria: g.categoria,
          gastadoMes,
          comprasMes: g.mes.gastos.size,
          comprasEnBase: g.base.gastos.size,
          tipo: g.base.gastos.size === 0 ? "nuevo" : "ocasional",
        });
      }
    }
  }

  const pesoMes = r(pesoDesconocido.mes);
  const pesoBase = r(pesoDesconocido.base / MESES_BASE_VARIACION);

  const textoLibrePorCategoria = [...textoLibre].map(([categoria, t]) => {
    const gastadoMes = r(t.mes);
    const gastadoBasePorMes = r(t.base / MESES_BASE_VARIACION);
    return { categoria, gastadoMes, gastadoBasePorMes, diferencia: r(gastadoMes - gastadoBasePorMes) };
  });
  const totalTextoLibre = textoLibrePorCategoria.reduce((acc, t) => acc + t.diferencia, 0);

  aumentos.sort((a, b) => b.diferencia - a.diferencia);
  bajas.sort((a, b) => a.diferencia - b.diferencia);
  noHabituales.sort((a, b) => b.gastadoMes - a.gastadoMes);
  textoLibrePorCategoria.sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia));
  const totales = {
    aumentos: aumentos.length,
    bajas: bajas.length,
    noHabituales: noHabituales.length,
    textoLibrePorCategoria: textoLibrePorCategoria.length,
  };
  const recortado = Object.values(totales).some((n) => n > MAX_FILAS_VARIACION);

  const categoriasPedidas = p.categoriaIds.length
    ? db
        .select({ id: categorias.id, nombre: categorias.nombre })
        .from(categorias)
        .where(inArray(categorias.id, p.categoriaIds))
        .all()
    : [];

  const aclaraciones = [
    `La base es el promedio mensual de ${p.base.etiqueta} (${MESES_BASE_VARIACION} meses completos). El mes en curso nunca entra.`,
    `Habitual: un ítem con al menos una compra en cada uno de los ${MESES_BASE_VARIACION} meses de la base. Una compra es un gasto, cualquiera sea la cantidad.`,
    "Los tres efectos de cada ítem habitual suman su diferencia, y los renglones del resumen suman la variación. El efecto precio incluye ofertas y haber comprado en un comercio más caro.",
  ];
  if (pesoMes !== 0 || pesoBase !== 0) {
    aclaraciones.push(
      "Las compras con peso desconocido van en su propio renglón: no tienen precio por kilo ni unidades.",
    );
  }
  if (textoLibrePorCategoria.length > 0) {
    aclaraciones.push(
      "Las líneas en texto libre no tienen ítem del catálogo: van por categoría, sin efectos.",
    );
  }
  if (cuotas.mes !== 0 || cuotas.base !== 0) {
    aclaraciones.push(
      "Las compras en cuotas y sus cuotas no entran en la variación. Sumando cuotasCobradas al total, el total del mes es el que muestran los reportes de la app.",
    );
  }
  if (p.categoriaIds.length > categoriasPedidas.length) {
    const faltan = p.categoriaIds.filter((id) => !categoriasPedidas.some((c) => c.id === id));
    aclaraciones.push(`Estos ids no son categorías: ${faltan.join(", ")}.`);
  }
  if (recortado) {
    aclaraciones.push(
      `Las listas se recortaron a ${MAX_FILAS_VARIACION} filas, las de mayor monto; los totales reales están en \`totales\` y el resumen incluye todo.`,
    );
  }
  const mesRedondeado = r(totalMes);
  const promedioBase = r(totalBase / MESES_BASE_VARIACION);
  const variacion = r(mesRedondeado - promedioBase);
  const partes = {
    habitualesPorPrecio: r(resumen.habitualesPorPrecio),
    habitualesPorCantidadDeCompras: r(resumen.habitualesPorCantidadDeCompras),
    habitualesPorUnidadesPorCompra: r(resumen.habitualesPorUnidadesPorCompra),
    habitualesNoComprados: r(resumen.habitualesNoComprados),
    noHabituales: r(resumen.noHabituales),
    pesoDesconocido: r(pesoMes - pesoBase),
    textoLibre: r(totalTextoLibre),
  };
  const redondeo = r(variacion - Object.values(partes).reduce((a, b) => a + b, 0));
  if (redondeo !== 0) {
    aclaraciones.push(
      "redondeo es la diferencia de centavos entre redondear cada ítem y redondear el total; con él, los renglones suman la variación.",
    );
  }
  if (totalMes === 0 && totalBase === 0) {
    aclaraciones.push(`No hay gastos registrados en ${p.mes.etiqueta} ni en la base.`);
  }

  const nombresCategorias = categoriasPedidas.map((c) => c.nombre);
  return {
    respuesta: {
      hoy,
      mes: { desde: p.mes.desde, hasta: p.mes.hasta, etiqueta: p.mes.etiqueta },
      base: { desde: p.base.desde, hasta: p.base.hasta, etiqueta: p.base.etiqueta },
      filtros: { categorias: nombresCategorias.length > 0 ? nombresCategorias : "todas" },
      resumen: {
        totalMes: mesRedondeado,
        promedioBase,
        variacion,
        ...partes,
        ...(redondeo !== 0 ? { redondeo } : {}),
        cuotasCobradas: { mes: r(cuotas.mes), promedioBase: r(cuotas.base / MESES_BASE_VARIACION) },
      },
      aumentos: aumentos.slice(0, MAX_FILAS_VARIACION),
      bajas: bajas.slice(0, MAX_FILAS_VARIACION),
      noHabituales: noHabituales.slice(0, MAX_FILAS_VARIACION),
      textoLibrePorCategoria: textoLibrePorCategoria.slice(0, MAX_FILAS_VARIACION),
      totales,
      recortado,
      aclaraciones,
    },
    consulta: {
      herramienta: "variacion_mes",
      parametros: { mes: p.mes.desde.slice(0, 7), categoriaIds: p.categoriaIds },
      resumen: `variación de ${p.mes.etiqueta} contra ${p.base.etiqueta}${
        nombresCategorias.length > 0 ? ` (${nombresCategorias.join(", ")})` : ""
      }`,
    },
  };
}

const DIAS_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function etiquetaDeLinea(l: {
  itemNombre: string | null;
  itemMarca: string | null;
  itemTamano: string | null;
}): string {
  return [l.itemNombre, l.itemMarca, l.itemTamano].filter(Boolean).join(" ");
}

function porcentajeDe(parte: number, total: number): number {
  return total > 0 ? Math.round((parte / total) * 1000) / 10 : 0;
}

/**
 * Las líneas del período en el modo de totales de `/reportes` (sin la compra
 * en cuotas, con sus cuotas), con los filtros que `obtenerLineas` no aplica.
 */
async function lineasDelPeriodo(
  periodo: PeriodoResuelto,
  filtros: FiltrosConsulta,
): Promise<LineaConSobreprecio[]> {
  const lineas = await obtenerLineasConSobreprecio({
    desde: periodo.desde,
    hasta: periodo.hasta,
    ...(filtros.categoriaIds.length > 0 ? { categoriaIds: filtros.categoriaIds } : {}),
    ...(filtros.emisorIds.length > 0 ? { emisorIds: filtros.emisorIds } : {}),
  });
  return lineas.filter(
    (l) =>
      (filtros.itemIds.length === 0 ||
        (l.itemCatalogoId !== null && filtros.itemIds.includes(l.itemCatalogoId))) &&
      (!filtros.soloHormiga || l.esHormiga),
  );
}

/** Los filtros con nombres, para el modelo y para el resumen que ve el usuario. */
function describirFiltros(filtros: FiltrosConsulta) {
  const nombres = <T extends { id: number; nombre: string }>(filas: T[], ids: number[]) =>
    ids.map((id) => filas.find((f) => f.id === id)?.nombre ?? `id ${id} inexistente`);
  const categoriasFiltro = filtros.categoriaIds.length
    ? nombres(
        db.select({ id: categorias.id, nombre: categorias.nombre }).from(categorias)
          .where(inArray(categorias.id, filtros.categoriaIds)).all(),
        filtros.categoriaIds,
      )
    : [];
  const comerciosFiltro = filtros.emisorIds.length
    ? nombres(
        db.select({ id: emisores.id, nombre: emisores.nombre }).from(emisores)
          .where(inArray(emisores.id, filtros.emisorIds)).all(),
        filtros.emisorIds,
      )
    : [];
  const itemsFiltro = filtros.itemIds.length
    ? nombres(
        db.select({ id: itemsCatalogo.id, nombre: itemsCatalogo.nombre }).from(itemsCatalogo)
          .where(inArray(itemsCatalogo.id, filtros.itemIds)).all(),
        filtros.itemIds,
      )
    : [];
  const partes = [
    ...categoriasFiltro,
    ...comerciosFiltro,
    ...itemsFiltro,
    ...(filtros.soloHormiga ? ["sólo hormiga"] : []),
  ];
  return {
    filtros: {
      ...(categoriasFiltro.length ? { categorias: categoriasFiltro } : {}),
      ...(comerciosFiltro.length ? { comercios: comerciosFiltro } : {}),
      ...(itemsFiltro.length ? { items: itemsFiltro } : {}),
      ...(filtros.soloHormiga ? { soloHormiga: true } : {}),
    },
    texto: partes.length > 0 ? ` (${partes.join(", ")})` : "",
  };
}

const ACLARACION_CUOTAS_TOTALES =
  "Una compra en cuotas no suma en su fecha: suman sus cuotas, en el mes en que se cobran. Es la misma regla que los reportes de la app.";

function totalesRedondeados(lineas: LineaConSobreprecio[]) {
  const t = totalesDeLineas(lineas);
  return {
    total: redondearCentavos(t.totalGastado),
    cantidadGastos: t.cantidadGastos,
    hormiga: redondearCentavos(t.totalHormiga),
    sobreprecio: redondearCentavos(t.totalSobreprecio),
    potencialAhorro: redondearCentavos(t.potencialAhorro),
  };
}

async function resumenGasto(
  p: ParametrosResumenGasto,
  hoy: string,
): Promise<ResultadoHerramienta> {
  const lineas = await lineasDelPeriodo(p.periodo, p.filtros);
  const totales = totalesRedondeados(lineas);
  const { filtros, texto: textoFiltros } = describirFiltros(p.filtros);
  const aclaraciones = [ACLARACION_CUOTAS_TOTALES];
  let grupos: Record<string, unknown>[] | undefined;
  let totalGrupos = 0;

  if (p.agruparPor) {
    const agrupar = p.agruparPor;
    const mapa = new Map<string, { etiqueta: string; orden: string; lineas: LineaConSobreprecio[] }>();
    const agregar = (clave: string, etiqueta: string, orden: string, l: LineaConSobreprecio) => {
      const g = mapa.get(clave) ?? { etiqueta, orden, lineas: [] };
      g.lineas.push(l);
      mapa.set(clave, g);
    };
    if (agrupar === "mes") {
      for (let mes = p.periodo.desde.slice(0, 7); mes <= p.periodo.hasta.slice(0, 7); mes = sumarMeses(`${mes}-01`, 1).slice(0, 7)) {
        mapa.set(mes, { etiqueta: mes, orden: mes, lineas: [] });
      }
    }
    for (const l of lineas) {
      switch (agrupar) {
        case "categoria":
          agregar(String(l.categoriaId), l.categoriaNombre, "", l);
          break;
        case "comercio":
          agregar(String(l.emisorId), l.emisorNombre, "", l);
          break;
        case "item":
          if (l.itemCatalogoId === null) agregar("sin-item", "Líneas en texto libre (sin ítem del catálogo)", "", l);
          else agregar(String(l.itemCatalogoId), etiquetaDeLinea(l), "", l);
          break;
        case "mes":
          agregar(l.fecha.slice(0, 7), l.fecha.slice(0, 7), l.fecha.slice(0, 7), l);
          break;
        case "semana": {
          const lunes = lunesDeLaSemana(l.fecha);
          agregar(lunes, `semana del ${lunes}`, lunes, l);
          break;
        }
        case "diaSemana": {
          const dia = diaDeLaSemana(l.fecha);
          agregar(String(dia), DIAS_SEMANA[dia], String((dia + 6) % 7), l);
          break;
        }
      }
    }

    const cronologico = agrupar === "mes" || agrupar === "semana" || agrupar === "diaSemana";
    const filas = [...mapa.values()].map((g) => {
      const t = totalesRedondeados(g.lineas);
      const fechas = [...new Set(g.lineas.map((l) => l.fecha))].sort();
      return {
        grupo: g.etiqueta,
        orden: g.orden,
        total: t.total,
        porcentajeDelTotal: porcentajeDe(t.total, totales.total),
        hormiga: t.hormiga,
        sobreprecio: t.sobreprecio,
        compras: t.cantidadGastos,
        ...(agrupar === "item"
          ? {
              cadaCuantosDias:
                t.cantidadGastos >= 2
                  ? Math.round((diasEntre(fechas[0], fechas[fechas.length - 1]) / (t.cantidadGastos - 1)) * 10) / 10
                  : null,
            }
          : {}),
      };
    });
    filas.sort((a, b) => (cronologico ? a.orden.localeCompare(b.orden) : b.total - a.total));
    totalGrupos = filas.length;
    const recortadas = cronologico ? filas.slice(-MAX_GRUPOS_RESUMEN) : filas.slice(0, MAX_GRUPOS_RESUMEN);
    grupos = recortadas.map(({ orden: _orden, ...fila }, i) => {
      void _orden;
      return agrupar === "mes" && i > 0
        ? { ...fila, diferenciaConElMesAnterior: redondearCentavos(fila.total - recortadas[i - 1].total) }
        : fila;
    });
    aclaraciones.push("porcentajeDelTotal es sobre el total del período con los mismos filtros. compras son gastos distintos.");
    if (agrupar === "item") {
      aclaraciones.push("cadaCuantosDias es el promedio de días entre la primera y la última compra del período; null con una sola compra.");
    }
    if (agrupar === "mes" && p.periodo.hasta.slice(0, 7) === hoy.slice(0, 7)) {
      aclaraciones.push("El último mes es el mes en curso, que todavía no terminó: no es comparable con los anteriores.");
    }
    if (totalGrupos > MAX_GRUPOS_RESUMEN) {
      aclaraciones.push(
        cronologico
          ? `Hay ${totalGrupos} grupos: se muestran los ${MAX_GRUPOS_RESUMEN} más recientes.`
          : `Hay ${totalGrupos} grupos: se muestran los ${MAX_GRUPOS_RESUMEN} de mayor total.`,
      );
    }
  }
  if (lineas.length === 0) aclaraciones.push("No hay gastos en el período con esos filtros.");

  return {
    respuesta: {
      hoy,
      periodo: p.periodo,
      filtros,
      ...totales,
      ...(grupos ? { agrupadoPor: p.agruparPor, grupos, totalGrupos } : {}),
      recortado: totalGrupos > MAX_GRUPOS_RESUMEN,
      aclaraciones,
    },
    consulta: {
      herramienta: "resumen_gasto",
      parametros: { ...p, periodo: { desde: p.periodo.desde, hasta: p.periodo.hasta } },
      resumen: `gasto de ${p.periodo.etiqueta}${p.agruparPor ? ` por ${p.agruparPor}` : ""}${textoFiltros}`,
    },
  };
}

async function sobreprecio(
  p: ParametrosSobreprecio,
  hoy: string,
): Promise<ResultadoHerramienta> {
  const lineas = await lineasDelPeriodo(p.periodo, p.filtros);
  const { filtros, texto: textoFiltros } = describirFiltros(p.filtros);
  const margen = await leerAjuste("margenSobreprecioPeso");
  const ventana = await leerAjuste("ventanaMesesReferencia");
  const r = redondearCentavos;

  const grupos =
    p.agruparPor === "item"
      ? itemsConSobreprecio(lineas).map((i) => ({
          itemId: i.itemCatalogoId,
          item: [i.nombre, i.marca].filter(Boolean).join(" "),
          pagadoDeMas: r(i.pagadoDeMas),
          comprasConSobreprecio: i.comprasConSobreprecio,
          totalPagado: r(i.totalPagado),
          precioPagadoMax: r(i.precioPagadoMax),
          referencia: {
            precio: r(i.precioMinimoConocido),
            unidad: i.unidadReferencia,
            comercio: i.dondeEstaMasBarato,
          },
        }))
      : [
          ...lineas
            .filter((l) => l.referencia)
            .reduce((mapa, l) => {
              const g = mapa.get(l.emisorId) ?? {
                comercio: l.emisorNombre,
                pagadoDeMas: 0,
                comprasConSobreprecio: 0,
                items: new Set<number>(),
              };
              g.pagadoDeMas += l.pagadoDeMas;
              g.comprasConSobreprecio += 1;
              if (l.itemCatalogoId !== null) g.items.add(l.itemCatalogoId);
              return mapa.set(l.emisorId, g);
            }, new Map<number, { comercio: string; pagadoDeMas: number; comprasConSobreprecio: number; items: Set<number> }>())
            .values(),
        ]
          .map((g) => ({
            comercio: g.comercio,
            pagadoDeMas: r(g.pagadoDeMas),
            comprasConSobreprecio: g.comprasConSobreprecio,
            itemsDistintos: g.items.size,
          }))
          .sort((a, b) => b.pagadoDeMas - a.pagadoDeMas);

  const aclaraciones = [
    `La referencia de cada ítem es el precio más bajo sin ofertas de los últimos ${ventana} meses, en cualquier comercio. Sólo cuentan las compras marcadas con sobreprecio.`,
    `Para lo que se vende por kilo o litro se compara contra la referencia más un margen del ${Math.round(margen * 100)}%, por la variación del peso.`,
    "comprasConSobreprecio cuenta líneas de gasto, como los reportes de la app.",
    ACLARACION_CUOTAS_TOTALES,
  ];
  if (grupos.length > MAX_GRUPOS_RESUMEN) {
    aclaraciones.push(`Hay ${grupos.length} grupos: se muestran los ${MAX_GRUPOS_RESUMEN} que más pagaron de más.`);
  }
  if (grupos.length === 0) aclaraciones.push("No hay compras con sobreprecio en el período con esos filtros.");

  return {
    respuesta: {
      hoy,
      periodo: p.periodo,
      filtros,
      pagadoDeMas: r(totalesDeLineas(lineas).totalSobreprecio),
      agrupadoPor: p.agruparPor,
      grupos: grupos.slice(0, MAX_GRUPOS_RESUMEN),
      totalGrupos: grupos.length,
      recortado: grupos.length > MAX_GRUPOS_RESUMEN,
      aclaraciones,
    },
    consulta: {
      herramienta: "sobreprecio",
      parametros: { ...p, periodo: { desde: p.periodo.desde, hasta: p.periodo.hasta } },
      resumen: `sobreprecio de ${p.periodo.etiqueta} por ${p.agruparPor}${textoFiltros}`,
    },
  };
}

async function compras(p: ParametrosCompras, hoy: string): Promise<ResultadoHerramienta> {
  const excluidos = gastosDeCuotas();
  const palabras = p.texto ? normalizarTextoComparable(p.texto).split(" ").filter(Boolean) : [];
  const todas = await obtenerLineas({
    desde: p.periodo.desde,
    hasta: p.periodo.hasta,
    ...(p.filtros.categoriaIds.length > 0 ? { categoriaIds: p.filtros.categoriaIds } : {}),
    ...(p.filtros.emisorIds.length > 0 ? { emisorIds: p.filtros.emisorIds } : {}),
  });
  const enCuotas = new Set(todas.filter((l) => excluidos.has(l.gastoId)).map((l) => l.gastoId)).size;
  const lineas = todas.filter((l) => {
    if (excluidos.has(l.gastoId)) return false;
    if (p.filtros.itemIds.length > 0 && (l.itemCatalogoId === null || !p.filtros.itemIds.includes(l.itemCatalogoId))) return false;
    if (p.filtros.soloHormiga && !l.esHormiga) return false;
    if (palabras.length === 0) return true;
    const pajar = normalizarTextoComparable(`${etiquetaDeLinea(l)} ${l.descripcion ?? ""}`);
    return palabras.every((w) => pajar.includes(w));
  });

  const clave = (l: LineaPlana) =>
    p.orden === "importe" ? l.total : p.orden === "precio" ? l.precio : 0;
  lineas.sort((a, b) => {
    const porOrden = p.orden === "fecha" ? a.fecha.localeCompare(b.fecha) : clave(a) - clave(b);
    const conSentido = p.ascendente ? porOrden : -porOrden;
    return conSentido !== 0 ? conSentido : b.fecha.localeCompare(a.fecha);
  });

  const filas = lineas.slice(0, p.limite).map((l) => {
    const marcas = [
      ...(l.esHormiga ? ["hormiga"] : []),
      ...(l.esOferta ? ["oferta"] : []),
      ...(l.esSobreprecio ? ["sobreprecio"] : []),
      ...(l.esPesoDesconocido ? ["peso desconocido"] : []),
      ...(l.itemCatalogoId === null ? ["texto libre"] : []),
    ];
    return {
      fecha: l.fecha,
      comercio: l.emisorNombre,
      ...(l.itemCatalogoId !== null
        ? { itemId: l.itemCatalogoId, item: etiquetaDeLinea(l) }
        : { descripcion: l.descripcion }),
      categoria: l.categoriaNombre,
      cantidad: l.cantidad,
      unidad: l.unidad,
      precio: redondearCentavos(l.precio),
      importe: redondearCentavos(l.total),
      ...(marcas.length > 0 ? { marcas } : {}),
    };
  });

  const { filtros, texto: textoFiltros } = describirFiltros(p.filtros);
  const aclaraciones = [
    "Para kg y L, precio es por kilo o por litro e importe es lo pagado.",
    "Una línea con peso desconocido tiene el importe pagado como precio: no es un precio por kilo.",
  ];
  if (enCuotas > 0) {
    aclaraciones.push(`Se excluyeron ${enCuotas} ${enCuotas === 1 ? "gasto" : "gastos"} en cuotas o de cuotas.`);
  }
  if (lineas.length > p.limite) {
    aclaraciones.push(`Hay ${lineas.length} líneas que coinciden: se muestran ${p.limite}. sumaDeLasQueCoinciden incluye todas.`);
  }
  if (lineas.length === 0) aclaraciones.push("No hay líneas que coincidan en el período.");

  return {
    respuesta: {
      hoy,
      periodo: p.periodo,
      filtros: { ...filtros, ...(p.texto ? { texto: p.texto } : {}) },
      lineas: filas,
      lineasQueCoinciden: lineas.length,
      sumaDeLasQueCoinciden: redondearCentavos(lineas.reduce((acc, l) => acc + l.total, 0)),
      recortado: lineas.length > p.limite,
      aclaraciones,
    },
    consulta: {
      herramienta: "compras",
      parametros: { ...p, periodo: { desde: p.periodo.desde, hasta: p.periodo.hasta } },
      resumen: `compras de ${p.periodo.etiqueta}${p.texto ? ` con "${p.texto}"` : ""}${textoFiltros}`,
    },
  };
}

function compromisos(p: ParametrosCompromisos, hoy: string): ResultadoHerramienta {
  const r = redondearCentavos;
  const desde = `${p.mes}-01`;
  const hasta = sumarDias(sumarMeses(desde, 1), -1);
  const numeroMes = Number(p.mes.slice(5, 7));
  const mesHoy = hoy.slice(0, 7);
  const siguienteMes = (mes: string) => sumarMeses(`${mes}-01`, 1).slice(0, 7);

  const pagos = db
    .select({
      gastoId: gastos.id,
      gastoFijoId: gastos.gastoFijoId,
      fecha: gastos.fecha,
      total: sql<number>`coalesce(sum(${gastoItems.precio} * ${gastoItems.cantidad}), 0)`,
    })
    .from(gastos)
    .leftJoin(gastoItems, eq(gastoItems.gastoId, gastos.id))
    .where(isNotNull(gastos.gastoFijoId))
    .groupBy(gastos.id)
    .all();
  const plantillas = db
    .select({
      id: gastosFijos.id,
      nombre: gastosFijos.nombre,
      categoria: categorias.nombre,
      importe: gastosFijos.importe,
      activo: gastosFijos.activo,
      meses: gastosFijos.meses,
    })
    .from(gastosFijos)
    .innerJoin(categorias, eq(categorias.id, gastosFijos.categoriaId))
    .all();

  type FijoDelMes = {
    nombre: string;
    categoria: string;
    estado: "pagado" | "pendiente";
    importe: number | null;
    fechaPago?: string;
    origenDelImporte?: string;
  };
  const fijos = plantillas.flatMap((f): FijoDelMes[] => {
    const propios = pagos.filter((pg) => pg.gastoFijoId === f.id);
    const enElMes = propios.filter((pg) => pg.fecha >= desde && pg.fecha <= hasta);
    const corresponde = f.activo && (f.meses == null || f.meses.includes(numeroMes));
    if (enElMes.length === 0 && !corresponde) return [];
    if (enElMes.length > 0) {
      return [{
        nombre: f.nombre,
        categoria: f.categoria,
        estado: "pagado",
        importe: r(enElMes.reduce((acc, pg) => acc + pg.total, 0)),
        fechaPago: enElMes.map((pg) => pg.fecha).sort().at(-1),
      }];
    }
    const ultimo = propios.sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
    const importe = f.importe ?? (ultimo ? r(ultimo.total) : null);
    return [{
      nombre: f.nombre,
      categoria: f.categoria,
      estado: "pendiente",
      importe,
      origenDelImporte: f.importe != null ? "importe esperado" : ultimo ? "último pago" : "desconocido",
    }];
  });

  const comprasPlan = db
    .select({
      compraId: comprasEnCuotas.id,
      cantidad: comprasEnCuotas.cantidadCuotas,
      fechaCompra: gastos.fecha,
      comercio: emisores.nombre,
    })
    .from(comprasEnCuotas)
    .innerJoin(gastos, eq(gastos.id, comprasEnCuotas.gastoId))
    .innerJoin(emisores, eq(emisores.id, gastos.emisorId))
    .all();
  const todasLasCuotas = comprasPlan.length
    ? db
        .select({ cuota: cuotasCompra, fechaCobro: gastos.fecha })
        .from(cuotasCompra)
        .leftJoin(gastos, eq(gastos.id, cuotasCompra.gastoId))
        .orderBy(asc(cuotasCompra.numero))
        .all()
    : [];

  let hayAtrasadas = false;
  const cuotas = comprasPlan.flatMap((c) => {
    const propias = todasLasCuotas.filter((x) => x.cuota.compraId === c.compraId);
    const pagadas = propias.filter((x) => x.cuota.pagada && x.fechaCobro);
    const ultimoCobro = pagadas.map((x) => x.fechaCobro!.slice(0, 7)).sort().at(-1);
    let mesEstimado = siguienteMes(ultimoCobro ?? c.fechaCompra.slice(0, 7));
    if (mesEstimado < mesHoy) {
      hayAtrasadas = true;
      mesEstimado = mesHoy;
    }
    const conMes = propias.map((x) => {
      if (x.cuota.pagada && x.fechaCobro) {
        return { numero: x.cuota.numero, mes: x.fechaCobro.slice(0, 7), importe: x.cuota.importePagado ?? x.cuota.importeCalculado, cobrada: true };
      }
      const mes = mesEstimado;
      mesEstimado = siguienteMes(mesEstimado);
      return { numero: x.cuota.numero, mes, importe: x.cuota.importeCalculado, cobrada: false };
    });
    const delMes = conMes.filter((x) => x.mes === p.mes);
    const despues = conMes.filter((x) => x.mes > p.mes && !x.cobrada);
    if (delMes.length === 0 && despues.length === 0) return [];
    return [{
      compra: `${c.comercio}, ${c.fechaCompra}`,
      cuotasDelMes: delMes.map((x) => ({
        cuota: `${x.numero}/${c.cantidad}`,
        importe: r(x.importe),
        estado: x.cobrada ? "cobrada" : "estimada",
      })),
      quedanDespues: { cuotas: despues.length, importe: r(despues.reduce((acc, x) => acc + x.importe, 0)) },
    }];
  });

  const fijosPagados = fijos.filter((f) => f.estado === "pagado").reduce((acc, f) => acc + (f.importe ?? 0), 0);
  const fijosPendientes = fijos.filter((f) => f.estado === "pendiente").reduce((acc, f) => acc + (f.importe ?? 0), 0);
  const cuotasDelMes = cuotas.flatMap((c) => c.cuotasDelMes);
  const cuotasCobradas = cuotasDelMes.filter((c) => c.estado === "cobrada").reduce((acc, c) => acc + c.importe, 0);
  const cuotasEstimadas = cuotasDelMes.filter((c) => c.estado === "estimada").reduce((acc, c) => acc + c.importe, 0);
  const sinImporte = fijos.filter((f) => f.importe === null).length;

  const aclaraciones = [
    "Un gasto fijo pendiente se cuenta con su importe esperado o, si no tiene, con el de su último pago.",
    "El mes de una cuota todavía no cobrada es una estimación: una cuota por mes a partir de la última cobrada (o del mes siguiente a la compra).",
  ];
  if (hayAtrasadas) {
    aclaraciones.push("Hay cuotas que se esperaban antes de este mes y no figuran cobradas: puede faltar importar un estado de cuenta. Se estiman a partir del mes en curso.");
  }
  if (sinImporte > 0) {
    aclaraciones.push(`${sinImporte} ${sinImporte === 1 ? "gasto fijo pendiente no tiene" : "gastos fijos pendientes no tienen"} importe conocido y no ${sinImporte === 1 ? "suma" : "suman"} al total.`);
  }
  if (fijos.length === 0 && cuotas.length === 0) aclaraciones.push(`No hay gastos fijos ni cuotas para ${p.etiqueta}.`);

  return {
    respuesta: {
      hoy,
      mes: { desde, hasta, etiqueta: p.etiqueta },
      totalComprometido: r(fijosPagados + fijosPendientes + cuotasCobradas + cuotasEstimadas),
      yaPagado: r(fijosPagados + cuotasCobradas),
      pendiente: r(fijosPendientes + cuotasEstimadas),
      gastosFijos: fijos,
      cuotas,
      aclaraciones,
    },
    consulta: {
      herramienta: "compromisos",
      parametros: { mes: p.mes },
      resumen: `compromisos de ${p.etiqueta}`,
    },
  };
}
