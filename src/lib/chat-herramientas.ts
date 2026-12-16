import type { DeclaracionHerramienta } from "@/lib/ia-cliente";
import { esFechaISOValida, redondearCentavos } from "@/lib/formato";
import { diaDeLaSemana, sumarDias, sumarMeses } from "@/lib/fechas";

export const MAX_FILAS_BUSQUEDA = 20;
export const MAX_ITEMS_PRECIOS = 20;
export const MAX_COMERCIOS_POR_ITEM = 10;
export const MAX_FILAS_RANKING = 15;
export const DIAS_PRECIO_DESACTUALIZADO = 60;
const MAX_LARGO_TEXTO_BUSQUEDA = 100;
const MAX_MESES_COMPLETOS = 24;

export const TIPOS_BUSQUEDA = [
  "items",
  "categorias",
  "comercios",
  "textoLibre",
] as const;
export type TipoBusqueda = (typeof TIPOS_BUSQUEDA)[number];

export type Validado<T> = { ok: true; valor: T } | { ok: false; error: string };

export type ParametrosBuscar = { texto: string; tipos: TipoBusqueda[] };

export type ParametrosPreciosItem = {
  itemIds: number[];
  historia: "ventana" | "todo";
};

export const MAX_GRUPOS_RESUMEN = 30;
export const MAX_COMPRAS = 50;
const COMPRAS_POR_DEFECTO = 20;

export const AGRUPACIONES_RESUMEN = [
  "categoria",
  "comercio",
  "item",
  "mes",
  "semana",
  "diaSemana",
] as const;
export type AgrupacionResumen = (typeof AGRUPACIONES_RESUMEN)[number];

export type FiltrosConsulta = {
  categoriaIds: number[];
  emisorIds: number[];
  itemIds: number[];
  soloHormiga: boolean;
};

export type ParametrosResumenGasto = {
  periodo: PeriodoResuelto;
  filtros: FiltrosConsulta;
  agruparPor: AgrupacionResumen | null;
};

export type ParametrosSobreprecio = {
  periodo: PeriodoResuelto;
  filtros: FiltrosConsulta;
  agruparPor: "item" | "comercio";
};

export type ParametrosCompras = {
  periodo: PeriodoResuelto;
  filtros: FiltrosConsulta;
  texto: string | null;
  orden: "fecha" | "importe" | "precio";
  ascendente: boolean;
  limite: number;
};

export type ParametrosCompromisos = { mes: string; etiqueta: string };

const ESQUEMA_PERIODO = {
  type: "object",
  description:
    'Período, resuelto con la fecha de hoy del servidor. tipo: "mes_en_curso" (del 1 a hoy), "mes_anterior", "ultimos_meses_completos" (con n), "mes" (con mes: "AAAA-MM", o "10" sin año para la última vez que fue ese mes) o "rango" (con desde y hasta, "AAAA-MM-DD").',
  properties: {
    tipo: {
      type: "string",
      enum: ["mes_en_curso", "mes_anterior", "ultimos_meses_completos", "mes", "rango"],
    },
    n: { type: "integer" },
    mes: { type: "string" },
    desde: { type: "string" },
    hasta: { type: "string" },
  },
  required: ["tipo"],
};

const PROPIEDADES_FILTROS = {
  categoriaIds: {
    type: "array",
    items: { type: "integer" },
    description: "Sólo estas categorías (ids de `buscar`).",
  },
  emisorIds: {
    type: "array",
    items: { type: "integer" },
    description: "Sólo estos comercios (ids de `buscar`).",
  },
  itemIds: {
    type: "array",
    items: { type: "integer" },
    description: "Sólo estos ítems del catálogo (ids de `buscar`).",
  },
  soloHormiga: {
    type: "boolean",
    description: "Sólo los gastos hormiga: compras chicas e impulsivas que el usuario marcó como evitables.",
  },
};

/**
 * Las herramientas que el chat le ofrece al modelo. Son constantes, como
 * `PROMPT_SISTEMA_CHAT`: nada dinámico, para que el prefijo de cada request
 * sea el mismo. Las reglas de dominio que el modelo necesita para leer un
 * resultado van en la `description` de la herramienta, no en el prompt.
 */
export const DECLARACIONES_HERRAMIENTAS: DeclaracionHerramienta[] = [
  {
    name: "buscar",
    description:
      "Busca ítems del catálogo, categorías, comercios y líneas en texto libre por nombre, marca, tamaño, alias de ticket o descripción, sin distinguir tildes ni mayúsculas. Usala para pasar de palabras (\"pizza\", \"el súper\") a ids antes de usar las otras herramientas. Devuelve hasta 20 filas por tipo, las más compradas primero. Un ítem es un producto del catálogo de un comercio o marca: el mismo producto comprado en otro lado puede ser otro ítem, así que si hay varias coincidencias razonables, usalas todas o preguntá cuál. Una línea en texto libre no tiene ítem ni historial de precio. Una compra es un gasto (un ticket), cualquiera sea la cantidad. No cuenta las compras en cuotas ni sus cuotas.",
    parameters: {
      type: "object",
      properties: {
        texto: {
          type: "string",
          description: "Palabras a buscar. Todas tienen que aparecer.",
        },
        tipos: {
          type: "array",
          items: { type: "string", enum: [...TIPOS_BUSQUEDA] },
          description: "Qué buscar. Por defecto, todo.",
        },
      },
      required: ["texto"],
    },
  },
  {
    name: "precios_item",
    description:
      "Precios pagados por uno o más ítems del catálogo (ids de `buscar`), por comercio: último precio y su fecha, si fue oferta, mínimo sin ofertas, mínimo con ofertas, máximo, cantidad de compras y días desde la última. Por ítem: la referencia (el precio más bajo sin ofertas dentro de la ventana de meses de la app, el mismo que usa la app para marcar sobreprecio) y en qué comercio está, y el ahorro por compra y por mes si se hubiera pagado la referencia. Arriba, un ranking por último precio para cada unidad: en \"kg\" y \"L\" los precios son por kilo o por litro, y nunca se comparan con precios por pieza. Las ofertas cuentan y se marcan. Una compra con peso desconocido cuenta como compra pero no tiene precio por kilo. Las compras en cuotas y sus cuotas no entran.",
    parameters: {
      type: "object",
      properties: {
        itemIds: {
          type: "array",
          items: { type: "integer" },
          description: `Ids de ítems del catálogo, de 1 a ${MAX_ITEMS_PRECIOS}.`,
        },
        historia: {
          type: "string",
          enum: ["ventana", "todo"],
          description:
            "\"ventana\" (por defecto): sólo las compras dentro de la ventana de meses de la app. \"todo\": toda la historia.",
        },
      },
      required: ["itemIds"],
    },
  },
  {
    name: "variacion_mes",
    description:
      "Explica qué cambió en el gasto de un mes completo contra la base: el promedio mensual de los 3 meses completos anteriores. Nunca acepta el mes en curso, que no terminó. Un ítem es habitual si tuvo al menos una compra en cada uno de los 3 meses de la base; una compra es un gasto (un ticket), cualquiera sea la cantidad. La diferencia de cada ítem habitual se reparte en tres efectos que suman exactamente esa diferencia: precio (pagó más o menos por unidad, incluye ofertas y comprar en un comercio más caro), cantidad de compras (lo compró más o menos veces) y unidades por compra (llevó más o menos en cada compra). motivoPrincipal es el efecto de mayor valor absoluto. Lo comprado que no es habitual va aparte, como \"nuevo\" (sin compras en la base) u \"ocasional\". Las líneas con peso desconocido y las de texto libre van en renglones propios. Las compras en cuotas y sus cuotas no entran: las cuotas se informan aparte. Los renglones del resumen suman la variación total.",
    parameters: {
      type: "object",
      properties: {
        mes: {
          type: "string",
          description:
            'Mes a analizar: "AAAA-MM", o el número de mes sin año ("10") para la última vez que fue ese mes. Por defecto, el último mes completo.',
        },
        categoriaIds: {
          type: "array",
          items: { type: "integer" },
          description: "Sólo estas categorías (ids de `buscar`). Por defecto, todas.",
        },
      },
    },
  },
  {
    name: "resumen_gasto",
    description:
      "Cuánto se gastó en un período y en qué: total, cantidad de gastos, gasto hormiga (compras chicas e impulsivas marcadas como evitables), sobreprecio (lo pagado de más contra el precio de referencia) y potencial de ahorro (hormiga más sobreprecio, sin contar dos veces el sobreprecio de lo hormiga). Son los mismos números que los reportes de la app: una compra en cuotas no suma en su fecha, suman sus cuotas cuando se cobran. Con agruparPor, cada grupo trae su total, su porcentaje del total, lo hormiga, el sobreprecio y las compras (gastos distintos), hasta 30 grupos. Por \"item\" también da cada cuántos días se compra; por \"mes\" (con ultimos_meses_completos) trae la diferencia de cada mes contra el anterior, para ver si el gasto aumentó. Para explicar por qué cambió un mes, usá variacion_mes.",
    parameters: {
      type: "object",
      properties: {
        periodo: ESQUEMA_PERIODO,
        ...PROPIEDADES_FILTROS,
        agruparPor: {
          type: "string",
          enum: [...AGRUPACIONES_RESUMEN],
          description: "Cómo agrupar. Sin esto, sólo los totales.",
        },
      },
      required: ["periodo"],
    },
  },
  {
    name: "sobreprecio",
    description:
      "Cuánto se pagó de más en un período: en cada compra marcada con sobreprecio, la diferencia contra el precio de referencia de ese ítem (el más bajo sin ofertas dentro de la ventana de la app, en el comercio que indica). Es el mismo cálculo que el bloque \"Qué estás pagando de más\" de los reportes. Por ítem: lo pagado de más, en cuántas compras, el total pagado, el precio máximo pagado, la referencia y dónde está. Por comercio: lo pagado de más y en cuántas compras. Hasta 30 grupos, del que más al que menos.",
    parameters: {
      type: "object",
      properties: {
        periodo: ESQUEMA_PERIODO,
        ...PROPIEDADES_FILTROS,
        agruparPor: {
          type: "string",
          enum: ["item", "comercio"],
          description: 'Por defecto, "item".',
        },
      },
      required: ["periodo"],
    },
  },
  {
    name: "compras",
    description:
      "Las líneas compradas en un período: fecha, comercio, ítem o descripción, cantidad, unidad, precio, importe y marcas (hormiga, oferta, sobreprecio, peso desconocido, texto libre). Sirve para \"¿qué compré?\" y \"¿cuándo compré X por última vez?\". Para kg y L el precio es por kilo o por litro. Trae además cuántas líneas coinciden en total y cuánto suman. Las compras en cuotas y sus cuotas no entran.",
    parameters: {
      type: "object",
      properties: {
        periodo: ESQUEMA_PERIODO,
        ...PROPIEDADES_FILTROS,
        texto: {
          type: "string",
          description:
            "Palabras que tienen que aparecer en el ítem o la descripción de la línea, sin distinguir tildes. Sirve para las líneas en texto libre, que no tienen id.",
        },
        orden: {
          type: "string",
          enum: ["fecha", "importe", "precio"],
          description: 'Por defecto, "fecha".',
        },
        ascendente: {
          type: "boolean",
          description: "Por defecto, de mayor a menor (en fecha, lo más reciente primero).",
        },
        limite: {
          type: "integer",
          description: `Cuántas líneas devolver, hasta ${MAX_COMPRAS}. Por defecto, ${COMPRAS_POR_DEFECTO}.`,
        },
      },
      required: ["periodo"],
    },
  },
  {
    name: "compromisos",
    description:
      "Lo que ya está comprometido para un mes: los gastos fijos que corresponden a ese mes (pagados, con su importe, o pendientes, con el importe esperado o el del último pago) y las cuotas de compras en cuotas (cobradas ese mes, o a cobrar). Por cada compra en cuotas, además, cuántas cuotas y cuánto quedan después de ese mes. El mes en que se cobra una cuota todavía no cobrada es una estimación: una por mes a partir de la última cobrada.",
    parameters: {
      type: "object",
      properties: {
        mes: {
          type: "string",
          description:
            'Mes: "AAAA-MM", o el número de mes sin año ("3") para la próxima vez que sea ese mes. Por defecto, el mes en curso. Acepta meses futuros.',
        },
      },
    },
  },
];

/**
 * @param args argumentos de `buscar` tal como los mandó el modelo
 * @returns los parámetros validados, o un error para devolverle al modelo
 */
export function validarBuscar(args: unknown): Validado<ParametrosBuscar> {
  const a = comoObjeto(args);
  const texto = typeof a.texto === "string" ? a.texto.trim() : "";
  if (!texto) return { ok: false, error: "Falta `texto`: qué buscar." };
  if (texto.length > MAX_LARGO_TEXTO_BUSQUEDA) {
    return {
      ok: false,
      error: `\`texto\` es demasiado largo (máximo ${MAX_LARGO_TEXTO_BUSQUEDA} caracteres).`,
    };
  }
  if (a.tipos === undefined) {
    return { ok: true, valor: { texto, tipos: [...TIPOS_BUSQUEDA] } };
  }
  if (
    !Array.isArray(a.tipos) ||
    !a.tipos.every((t) => TIPOS_BUSQUEDA.includes(t as TipoBusqueda))
  ) {
    return {
      ok: false,
      error: `\`tipos\` tiene que ser una lista con algunos de: ${TIPOS_BUSQUEDA.join(", ")}.`,
    };
  }
  const tipos = [...new Set(a.tipos as TipoBusqueda[])];
  return {
    ok: true,
    valor: { texto, tipos: tipos.length > 0 ? tipos : [...TIPOS_BUSQUEDA] },
  };
}

/**
 * @param args argumentos de `precios_item` tal como los mandó el modelo
 * @returns los parámetros validados, o un error para devolverle al modelo
 */
export function validarPreciosItem(
  args: unknown,
): Validado<ParametrosPreciosItem> {
  const a = comoObjeto(args);
  const ids = idsValidos(a.itemIds);
  if (!ids || ids.length === 0) {
    return {
      ok: false,
      error:
        "`itemIds` tiene que ser una lista de ids enteros de ítems del catálogo. Obtenelos con `buscar`.",
    };
  }
  if (ids.length > MAX_ITEMS_PRECIOS) {
    return {
      ok: false,
      error: `Se pueden pedir hasta ${MAX_ITEMS_PRECIOS} ítems por consulta; llegaron ${ids.length}.`,
    };
  }
  if (
    a.historia !== undefined &&
    a.historia !== "ventana" &&
    a.historia !== "todo"
  ) {
    return { ok: false, error: '`historia` tiene que ser "ventana" o "todo".' };
  }
  return {
    ok: true,
    valor: {
      itemIds: ids,
      historia: a.historia === "todo" ? "todo" : "ventana",
    },
  };
}

export const MAX_FILAS_VARIACION = 20;
const MAX_CATEGORIAS = 50;
export const MESES_BASE_VARIACION = 3;

export type ParametrosVariacionMes = {
  mes: PeriodoResuelto;
  base: PeriodoResuelto & { meses: string[] };
  categoriaIds: number[];
};

/**
 * @param args argumentos de `variacion_mes` tal como los mandó el modelo
 * @param hoy fecha ISO de hoy
 * @returns el mes resuelto (nunca el en curso), su base y las categorías, o un error para el modelo
 */
export function validarVariacionMes(
  args: unknown,
  hoy: string,
): Validado<ParametrosVariacionMes> {
  const a = comoObjeto(args);
  const mes = resolverPeriodo(
    a.mes === undefined || a.mes === ""
      ? { tipo: "mes_anterior" }
      : { tipo: "mes", mes: a.mes },
    hoy,
    true,
  );
  if (!mes.ok) return mes;
  let categoriaIds: number[] = [];
  if (a.categoriaIds !== undefined) {
    const ids = idsValidos(a.categoriaIds);
    if (!ids || ids.length > MAX_CATEGORIAS) {
      return {
        ok: false,
        error: `\`categoriaIds\` tiene que ser una lista de hasta ${MAX_CATEGORIAS} ids enteros de categorías. Obtenelos con \`buscar\`.`,
      };
    }
    categoriaIds = ids;
  }
  return {
    ok: true,
    valor: { mes: mes.valor, base: baseDeVariacion(mesDe(mes.valor.desde)), categoriaIds },
  };
}

function baseDeVariacion(mes: string): PeriodoResuelto & { meses: string[] } {
  const meses = Array.from({ length: MESES_BASE_VARIACION }, (_, i) =>
    mesRelativo(mes, i - MESES_BASE_VARIACION),
  );
  return {
    desde: primerDia(meses[0]),
    hasta: ultimoDia(meses[meses.length - 1]),
    etiqueta: `${etiquetaMes(meses[0])} a ${etiquetaMes(meses[meses.length - 1])}`,
    meses,
  };
}

/**
 * @param mesesConCompra meses (`AAAA-MM`) en que el ítem tuvo al menos una compra
 * @param mesesBase los meses de la base
 * @returns si el ítem es habitual: compró en cada uno de los meses de la base
 */
export function esHabitual(mesesConCompra: Set<string>, mesesBase: string[]): boolean {
  return mesesBase.every((m) => mesesConCompra.has(m));
}

/** Compras (gastos distintos), unidades y plata de un ítem en un período. */
export type Agregado = { compras: number; unidades: number; gastado: number };

export type MotivoVariacion = "precio" | "cantidad_de_compras" | "unidades_por_compra";

/**
 * Reparte la diferencia de gasto de un ítem habitual entre el mes y el
 * promedio de la base en tres efectos. El gasto es compras × unidades por
 * compra × precio por unidad; el efecto precio se mide con las unidades del
 * mes y los otros dos con el precio de la base. El de unidades por compra se
 * calcula como resto de la diferencia ya redondeada, así los tres suman al
 * centavo. Un ítem no comprado en el mes no tiene precio: toda su baja es
 * cantidad de compras.
 * @param mes lo del mes analizado, sin líneas de peso desconocido
 * @param base lo de toda la base, sin líneas de peso desconocido
 * @param mesesBase cuántos meses tiene la base
 */
export function efectosVariacion(mes: Agregado, base: Agregado, mesesBase: number) {
  const n1 = mes.compras;
  const u1 = n1 > 0 ? mes.unidades / n1 : 0;
  const p1 = mes.unidades > 0 ? mes.gastado / mes.unidades : 0;
  const n0 = base.compras / mesesBase;
  const u0 = base.compras > 0 ? base.unidades / base.compras : 0;
  const p0 = base.unidades > 0 ? base.gastado / base.unidades : 0;

  const gastadoMes = redondearCentavos(mes.gastado);
  const gastadoBase = redondearCentavos(base.gastado / mesesBase);
  const diferencia = redondearCentavos(gastadoMes - gastadoBase);
  const precio = redondearCentavos((p1 - p0) * n1 * u1);
  const cantidadDeCompras = redondearCentavos((n1 - n0) * u0 * p0);
  const unidadesPorCompra = redondearCentavos(diferencia - precio - cantidadDeCompras);

  const candidatos: [MotivoVariacion, number][] = [
    ["precio", precio],
    ["cantidad_de_compras", cantidadDeCompras],
    ["unidades_por_compra", unidadesPorCompra],
  ];
  const motivoPrincipal = candidatos.reduce((max, c) =>
    Math.abs(c[1]) > Math.abs(max[1]) ? c : max,
  )[0];

  return {
    mes: {
      gastado: gastadoMes,
      compras: n1,
      unidadesPorCompra: redondearCantidad(u1),
      precioPorUnidad: n1 > 0 ? redondearCentavos(p1) : null,
    },
    base: {
      gastadoPorMes: gastadoBase,
      comprasPorMes: redondearCantidad(n0),
      unidadesPorCompra: redondearCantidad(u0),
      precioPorUnidad: redondearCentavos(p0),
    },
    diferencia,
    efectos: { precio, cantidadDeCompras, unidadesPorCompra },
    motivoPrincipal,
  };
}

function redondearCantidad(valor: number) {
  return Math.round(valor * 1000) / 1000;
}

function validarFiltros(a: Record<string, unknown>): Validado<FiltrosConsulta> {
  const listas: Record<"categoriaIds" | "emisorIds" | "itemIds", number[]> = {
    categoriaIds: [],
    emisorIds: [],
    itemIds: [],
  };
  for (const clave of ["categoriaIds", "emisorIds", "itemIds"] as const) {
    if (a[clave] === undefined) continue;
    const ids = idsValidos(a[clave]);
    if (!ids || ids.length > MAX_CATEGORIAS) {
      return {
        ok: false,
        error: `\`${clave}\` tiene que ser una lista de hasta ${MAX_CATEGORIAS} ids enteros. Obtenelos con \`buscar\`.`,
      };
    }
    listas[clave] = ids;
  }
  if (a.soloHormiga !== undefined && typeof a.soloHormiga !== "boolean") {
    return { ok: false, error: "`soloHormiga` tiene que ser true o false." };
  }
  return { ok: true, valor: { ...listas, soloHormiga: a.soloHormiga === true } };
}

function periodoYFiltros(
  args: unknown,
  hoy: string,
): Validado<{ a: Record<string, unknown>; periodo: PeriodoResuelto; filtros: FiltrosConsulta }> {
  const a = comoObjeto(args);
  if (a.periodo === undefined) {
    return { ok: false, error: "Falta `periodo`." };
  }
  const periodo = resolverPeriodo(a.periodo, hoy);
  if (!periodo.ok) return periodo;
  const filtros = validarFiltros(a);
  if (!filtros.ok) return filtros;
  return { ok: true, valor: { a, periodo: periodo.valor, filtros: filtros.valor } };
}

/**
 * @param args argumentos de `resumen_gasto` tal como los mandó el modelo
 * @param hoy fecha ISO de hoy
 */
export function validarResumenGasto(
  args: unknown,
  hoy: string,
): Validado<ParametrosResumenGasto> {
  const base = periodoYFiltros(args, hoy);
  if (!base.ok) return base;
  const { a, periodo, filtros } = base.valor;
  if (
    a.agruparPor !== undefined &&
    !AGRUPACIONES_RESUMEN.includes(a.agruparPor as AgrupacionResumen)
  ) {
    return {
      ok: false,
      error: `\`agruparPor\` tiene que ser uno de: ${AGRUPACIONES_RESUMEN.join(", ")}.`,
    };
  }
  return {
    ok: true,
    valor: {
      periodo,
      filtros,
      agruparPor: (a.agruparPor as AgrupacionResumen | undefined) ?? null,
    },
  };
}

/**
 * @param args argumentos de `sobreprecio` tal como los mandó el modelo
 * @param hoy fecha ISO de hoy
 */
export function validarSobreprecio(
  args: unknown,
  hoy: string,
): Validado<ParametrosSobreprecio> {
  const base = periodoYFiltros(args, hoy);
  if (!base.ok) return base;
  const { a, periodo, filtros } = base.valor;
  if (a.agruparPor !== undefined && a.agruparPor !== "item" && a.agruparPor !== "comercio") {
    return { ok: false, error: '`agruparPor` tiene que ser "item" o "comercio".' };
  }
  return {
    ok: true,
    valor: { periodo, filtros, agruparPor: a.agruparPor === "comercio" ? "comercio" : "item" },
  };
}

/**
 * @param args argumentos de `compras` tal como los mandó el modelo
 * @param hoy fecha ISO de hoy
 */
export function validarCompras(args: unknown, hoy: string): Validado<ParametrosCompras> {
  const base = periodoYFiltros(args, hoy);
  if (!base.ok) return base;
  const { a, periodo, filtros } = base.valor;
  const texto = typeof a.texto === "string" && a.texto.trim() ? a.texto.trim() : null;
  if (texto && texto.length > MAX_LARGO_TEXTO_BUSQUEDA) {
    return {
      ok: false,
      error: `\`texto\` es demasiado largo (máximo ${MAX_LARGO_TEXTO_BUSQUEDA} caracteres).`,
    };
  }
  if (
    a.orden !== undefined &&
    a.orden !== "fecha" &&
    a.orden !== "importe" &&
    a.orden !== "precio"
  ) {
    return { ok: false, error: '`orden` tiene que ser "fecha", "importe" o "precio".' };
  }
  const limite = a.limite === undefined ? COMPRAS_POR_DEFECTO : Number(a.limite);
  if (!Number.isInteger(limite) || limite < 1 || limite > MAX_COMPRAS) {
    return { ok: false, error: `\`limite\` tiene que ser un entero de 1 a ${MAX_COMPRAS}.` };
  }
  return {
    ok: true,
    valor: {
      periodo,
      filtros,
      texto,
      orden: (a.orden as ParametrosCompras["orden"] | undefined) ?? "fecha",
      ascendente: a.ascendente === true,
      limite,
    },
  };
}

/**
 * @param args argumentos de `compromisos` tal como los mandó el modelo
 * @param hoy fecha ISO de hoy
 * @returns el mes pedido (por defecto, el en curso; un mes sin año es su próxima vez, incluido el en curso)
 */
export function validarCompromisos(
  args: unknown,
  hoy: string,
): Validado<ParametrosCompromisos> {
  const a = comoObjeto(args);
  const mesHoy = mesDe(hoy);
  if (a.mes === undefined || a.mes === "") {
    return { ok: true, valor: { mes: mesHoy, etiqueta: etiquetaMes(mesHoy) } };
  }
  const texto = (typeof a.mes === "number" ? String(a.mes) : typeof a.mes === "string" ? a.mes : "").trim();
  const conAnio = texto.match(/^(\d{4})-(\d{1,2})$/);
  const sinAnio = texto.match(/^(\d{1,2})$/);
  const numero = Number(conAnio ? conAnio[2] : sinAnio?.[1]);
  if (!Number.isInteger(numero) || numero < 1 || numero > 12) {
    return {
      ok: false,
      error: '`mes` tiene que ser "AAAA-MM" (por ejemplo "2027-01") o el número de mes sin año ("3").',
    };
  }
  const mm = String(numero).padStart(2, "0");
  const anioHoy = Number(hoy.slice(0, 4));
  const mes = conAnio
    ? `${conAnio[1]}-${mm}`
    : `${mm >= hoy.slice(5, 7) ? anioHoy : anioHoy + 1}-${mm}`;
  return { ok: true, valor: { mes, etiqueta: etiquetaMes(mes) } };
}

/**
 * La semana (de lunes a domingo) de una fecha, identificada por su lunes.
 * @param fecha fecha ISO
 */
export function lunesDeLaSemana(fecha: string): string {
  return sumarDias(fecha, -((diaDeLaSemana(fecha) + 6) % 7));
}

export type PeriodoResuelto = { desde: string; hasta: string; etiqueta: string };

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/**
 * Traduce un período con nombre a fechas, con la fecha de hoy del servidor.
 * Acepta `mes_en_curso`, `mes_anterior`, `ultimos_meses_completos` (con `n`),
 * `mes` (`"2026-10"`, o `"10"` sin año: la última vez que fue ese mes hasta
 * hoy) y `rango` (`desde`/`hasta`).
 * @param valor el período tal como lo mandó el modelo
 * @param hoy fecha ISO de hoy
 * @param soloMesesCompletos si la consulta compara meses y no admite el mes en curso
 * @returns el período resuelto, o un error para devolverle al modelo
 */
export function resolverPeriodo(
  valor: unknown,
  hoy: string,
  soloMesesCompletos = false,
): Validado<PeriodoResuelto> {
  const p = comoObjeto(valor);
  const resuelto = resolverSinControl(p, hoy);
  if (!resuelto.ok) return resuelto;
  const { desde, hasta } = resuelto.valor;
  if (desde > hasta) {
    return { ok: false, error: "`desde` no puede ser posterior a `hasta`." };
  }
  if (desde > hoy) {
    return { ok: false, error: "El período es futuro: todavía no hay gastos." };
  }
  if (soloMesesCompletos && hasta >= primerDia(mesDe(hoy))) {
    return {
      ok: false,
      error:
        "Esta consulta compara sólo meses completos y el período incluye el mes en curso, que todavía no terminó. Usá el mes anterior o los últimos meses completos.",
    };
  }
  return resuelto;
}

function resolverSinControl(
  p: Record<string, unknown>,
  hoy: string,
): Validado<PeriodoResuelto> {
  const mesHoy = mesDe(hoy);
  switch (p.tipo) {
    case "mes_en_curso":
      return ok(primerDia(mesHoy), hoy, `lo que va de ${etiquetaMes(mesHoy)}`);
    case "mes_anterior":
      return periodoDeMes(mesRelativo(mesHoy, -1), hoy);
    case "ultimos_meses_completos": {
      const n = Number(p.n);
      if (!Number.isInteger(n) || n < 1 || n > MAX_MESES_COMPLETOS) {
        return {
          ok: false,
          error: `\`n\` tiene que ser un entero de 1 a ${MAX_MESES_COMPLETOS}.`,
        };
      }
      const primero = mesRelativo(mesHoy, -n);
      const ultimo = mesRelativo(mesHoy, -1);
      return ok(
        primerDia(primero),
        ultimoDia(ultimo),
        n === 1
          ? etiquetaMes(ultimo)
          : `${etiquetaMes(primero)} a ${etiquetaMes(ultimo)}`,
      );
    }
    case "mes": {
      const mes = mesPedido(p.mes, hoy);
      if (!mes) {
        return {
          ok: false,
          error:
            '`mes` tiene que ser "AAAA-MM" (por ejemplo "2026-10") o el número de mes sin año ("10").',
        };
      }
      if (mes > mesHoy) {
        return { ok: false, error: "Ese mes es futuro: todavía no hay gastos." };
      }
      return periodoDeMes(mes, hoy);
    }
    case "rango": {
      const desde = typeof p.desde === "string" ? p.desde : "";
      const hasta = typeof p.hasta === "string" ? p.hasta : "";
      if (!esFechaISOValida(desde) || !esFechaISOValida(hasta)) {
        return {
          ok: false,
          error: '`desde` y `hasta` tienen que ser fechas "AAAA-MM-DD".',
        };
      }
      return ok(desde, hasta, `del ${desde} al ${hasta}`);
    }
    default:
      return {
        ok: false,
        error:
          "`tipo` tiene que ser mes_en_curso, mes_anterior, ultimos_meses_completos, mes o rango.",
      };
  }
}

function mesPedido(valor: unknown, hoy: string): string | null {
  const texto = typeof valor === "number" ? String(valor) : valor;
  if (typeof texto !== "string") return null;
  const conAnio = texto.trim().match(/^(\d{4})-(\d{1,2})$/);
  const sinAnio = texto.trim().match(/^(\d{1,2})$/);
  const numero = Number((conAnio ?? sinAnio)?.[conAnio ? 2 : 1]);
  if (!Number.isInteger(numero) || numero < 1 || numero > 12) return null;
  const mm = String(numero).padStart(2, "0");
  if (conAnio) return `${conAnio[1]}-${mm}`;
  const anioHoy = Number(hoy.slice(0, 4));
  const anio = mm <= hoy.slice(5, 7) ? anioHoy : anioHoy - 1;
  return `${anio}-${mm}`;
}

function periodoDeMes(mes: string, hoy: string): Validado<PeriodoResuelto> {
  const fin = ultimoDia(mes);
  return fin > hoy
    ? ok(primerDia(mes), hoy, `lo que va de ${etiquetaMes(mes)}`)
    : ok(primerDia(mes), fin, etiquetaMes(mes));
}

function ok(
  desde: string,
  hasta: string,
  etiqueta: string,
): Validado<PeriodoResuelto> {
  return { ok: true, valor: { desde, hasta, etiqueta } };
}

function mesDe(fecha: string) {
  return fecha.slice(0, 7);
}

function primerDia(mes: string) {
  return `${mes}-01`;
}

function ultimoDia(mes: string) {
  return sumarDias(sumarMeses(primerDia(mes), 1), -1);
}

function mesRelativo(mes: string, meses: number) {
  return mesDe(sumarMeses(primerDia(mes), meses));
}

function etiquetaMes(mes: string) {
  return `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
}

function comoObjeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

function idsValidos(valor: unknown): number[] | null {
  if (!Array.isArray(valor)) return null;
  const ids = valor.map((v) => (typeof v === "string" ? Number(v) : v));
  if (!ids.every((id) => Number.isInteger(id) && (id as number) > 0)) return null;
  return [...new Set(ids as number[])];
}
