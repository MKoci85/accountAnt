import { ITEM_PAGO_TARJETA } from "@/lib/clasificacion-comercios";
import {
  normalizarUnidad,
  parsearTamano,
  type UnidadMedida,
} from "@/lib/precios-referencia";
import type { Categoria, GastoDetalle, ItemCatalogoConCategoria, LineaDesdeTicket } from "@/db/tipos";
import { redondearCentavos } from "@/lib/formato";

export type LineaGasto = {
  key: string;
  item: ItemCatalogoConCategoria;
  categoriaId: number;
  categoriaNombre: string;
  cantidad: number;
  precio: number | "";
  unidad: UnidadMedida;
  esHormiga: boolean;
  esSobreprecio: boolean;
  sobreprecioManual: boolean;
  esPrecioBase: boolean;
  esOferta: boolean;
  esPesoDesconocido: boolean;
  sinCatalogo: boolean;
  bloqueada: boolean;
  genericaEditable?: boolean;
  /**
   * Texto crudo con el que el ticket nombró esta línea, conservado aunque la
   * línea después se vincule a un ítem del catálogo: es lo único que permite
   * deshacer una vinculación equivocada sin borrar la línea y volver a
   * tipearla. Sólo lo llevan las líneas nacidas de un ticket — una agregada a
   * mano no tiene nada que restaurar.
   */
  origenTicket?: OrigenTicket;
  /**
   * Alias que vinculó esta línea, para poder borrarlo si el usuario deshace la
   * vinculación: el que se dio de alta al vincularla a mano, o el aprendido en
   * otra carga por el que se la reconoció sola (`ItemTicket.aliasTicket`). En
   * los dos casos ese alias es lo único que haría que el próximo escaneo
   * repita el error. Se guarda acá y no se recalcula al deshacer porque no
   * toda vinculación pasa por un alias (si el texto del ticket coincidía con
   * el nombre del ítem, no hay nada que borrar) y borrar de más se llevaría
   * puesto un alias legítimo que esta línea no usó.
   */
  aliasRegistrado?: { itemCatalogoId: number; texto: string };
  /**
   * Para qué comercio + ítem ya se resolvió la herencia de la marca hormiga en
   * esta línea. Es lo que hace que se aplique una sola vez: sin esto, cada
   * vuelta de la consulta volvería a marcar una línea que el usuario desmarcó
   * a propósito para esta compra.
   */
  hormigaHeredada?: { emisorId: number; itemId: number };
};

/**
 * Marca como hormiga las líneas cuyo ítem ya se compró como hormiga en ese
 * comercio. Cada línea se resuelve una sola vez por comercio + ítem: después
 * de eso la marca es del usuario, que puede sacarla para esta compra sin tocar
 * las anteriores. Si cambia el comercio o el ítem de la línea, una marca que
 * había venido heredada se retira antes de volver a decidir.
 * @returns El mismo arreglo si no hubo nada que cambiar.
 */
export function aplicarHormigaHeredada(
  lineas: LineaGasto[],
  emisorId: number | null,
  itemsHormiga: ReadonlySet<number>
): LineaGasto[] {
  let cambio = false;
  const resultado = lineas.map((linea) => {
    const previa = linea.hormigaHeredada;
    const itemId = linea.item.id;
    if (previa && previa.emisorId === emisorId && previa.itemId === itemId) {
      return linea;
    }
    if (emisorId !== null && itemId > 0 && itemsHormiga.has(itemId)) {
      cambio = true;
      return { ...linea, esHormiga: true, hormigaHeredada: { emisorId, itemId } };
    }
    if (previa) {
      cambio = true;
      return { ...linea, esHormiga: false, hormigaHeredada: undefined };
    }
    return linea;
  });
  return cambio ? resultado : lineas;
}

export type OrigenTicket = {
  nombre: string;
  tamano: string | null;
};

export function montoDeLinea(precio: number | ""): number {
  return precio === "" ? 0 : precio;
}

/**
 * Peso (o volumen) de una línea por kilo/litro a partir de lo que se pagó y del
 * precio por kilo: el caso de la balanza que no imprime el peso pero sí el
 * total. Se redondea con la menor cantidad de decimales (3 a 6) que, vuelta a
 * multiplicar por el precio, devuelve el total al centavo — con 3 fijos, un
 * precio por kilo alto deja el total de la línea corrido en centavos respecto
 * del ticket.
 * @returns `null` si falta el total o el precio por kilo.
 */
export function pesoDesdeTotal(
  total: number | "",
  precioPorUnidad: number | ""
): number | null {
  const t = montoDeLinea(total);
  const p = montoDeLinea(precioPorUnidad);
  if (!(t > 0) || !(p > 0)) return null;
  return dividirAlCentavo(t, p, 3);
}

/**
 * `total / divisor` con la menor cantidad de decimales (desde `minimo`, hasta
 * 6) que, vuelto a multiplicar por el divisor, devuelve el total al centavo.
 */
function dividirAlCentavo(total: number, divisor: number, minimo: number): number {
  const exacto = total / divisor;
  for (let decimales = minimo; decimales <= 6; decimales++) {
    const cociente = Number(exacto.toFixed(decimales));
    if (cociente > 0 && Math.abs(cociente * divisor - total) < 0.005) return cociente;
  }
  return Number(exacto.toFixed(6));
}

/**
 * Precio unitario de una línea de ticket que trae el importe total: "6 Huevos
 * $85" es 6 × 14,167, no 6 × 14.166666666666666. Con 2 decimales fijos el
 * total de la línea quedaría corrido (6 × 14,17 = 85,02).
 */
export function precioDesdeTotal(total: number, cantidad: number): number {
  return dividirAlCentavo(total, cantidad, 2);
}

const CATEGORIA_SIN_ASIGNAR: Categoria = {
  id: -1,
  nombre: "Sin asignar",
  color: null,
  descripcion: null,
  esServicio: false,
};

let contadorItemProvisorio = -1;

/**
 * Devuelve un id provisorio único para una línea todavía sin catalogar. Nunca
 * reusar un literal (el `-1` que había en `renombrarLinea`): dos líneas con el
 * mismo id provisorio se confunden entre sí en `claveAgrupacion`.
 */
export function idItemProvisorio(): number {
  return contadorItemProvisorio--;
}

/**
 * @returns true si la línea pertenece a una categoría marcada como servicio
 * (UTE, alquiler, una consulta médica): sin unidad de medida ni cantidad.
 */
export function esLineaDeServicio(
  linea: LineaGasto,
  categorias: Categoria[]
): boolean {
  return categorias.some((c) => c.id === linea.categoriaId && c.esServicio);
}

/**
 * Crea la línea vacía del botón "Agregar sin catálogo": el nombre se escribe a
 * mano y no espera vincularse a ningún ítem, sea un servicio (UTE, una consulta
 * médica) o una compra puntual que no vale la pena catalogar (un uniforme
 * deportivo). Que además lleve cantidad y unidad o un importe único lo decide
 * `esServicio` de la categoría, no esta función.
 */
export function lineaLibreNueva(categoria: Categoria): LineaGasto {
  return {
    key: `libre-${contadorItemProvisorio--}`,
    item: {
      id: -1,
      nombre: "",
      marca: null,
      tamano: null,
      descripcion: null,
      categoriaId: categoria.id,
      categoriaNombre: categoria.nombre,
      unidad: "un",
    },
    categoriaId: categoria.id,
    categoriaNombre: categoria.nombre,
    cantidad: 1,
    precio: "",
    unidad: "un",
    esHormiga: false,
    esSobreprecio: false,
    sobreprecioManual: false,
    esPrecioBase: false,
    esOferta: false,
    esPesoDesconocido: false,
    sinCatalogo: true,
    bloqueada: false,
  };
}

export type LineaConvertida = {
  nombre: string;
  cantidad: number;
  unidad: UnidadMedida;
  precio: number;
  importe: number;
};

/**
 * Colapsa a un importe único las líneas de servicio que se hubieran guardado
 * con cantidad o unidad (por ejemplo un gasto viejo de una categoría marcada
 * como servicio después). El monto se conserva: 3 × $500 pasa a 1 × $1.500.
 * @returns Las líneas ya normalizadas y el detalle de las que cambiaron, para
 * avisarle al usuario antes de que guarde.
 */
export function normalizarLineasDeServicio(
  lineas: LineaGasto[],
  categorias: Categoria[]
): { lineas: LineaGasto[]; convertidas: LineaConvertida[] } {
  const convertidas: LineaConvertida[] = [];

  const normalizadas = lineas.map((linea) => {
    if (!esLineaDeServicio(linea, categorias)) return linea;
    if (linea.cantidad === 1 && linea.unidad === "un" && !linea.esPesoDesconocido) {
      return linea;
    }

    const precio = montoDeLinea(linea.precio);
    const importe = linea.esPesoDesconocido
      ? precio
      : redondearCentavos(precio * linea.cantidad);

    convertidas.push({
      nombre: linea.item.nombre,
      cantidad: linea.cantidad,
      unidad: linea.unidad,
      precio,
      importe,
    });

    return {
      ...linea,
      cantidad: 1,
      unidad: "un" as UnidadMedida,
      precio: importe,
      esPesoDesconocido: false,
    };
  });

  return { lineas: normalizadas, convertidas };
}

function camposDesdeTicket(linea: LineaDesdeTicket): {
  cantidad: number;
  precio: number;
  unidad: UnidadMedida;
} {
  if (linea.pesoTicket && linea.pesoTicket > 0) {
    return {
      cantidad: linea.pesoTicket,
      precio: linea.precioPorKiloTicket ?? precioDesdeTotal(linea.precio, linea.pesoTicket),
      unidad: "kg",
    };
  }

  if (linea.precioPorKiloTicket && linea.precioPorKiloTicket > 0) {
    return {
      cantidad: Number((linea.precio / linea.precioPorKiloTicket).toFixed(3)),
      precio: linea.precioPorKiloTicket,
      unidad: "kg",
    };
  }

  const tamano = parsearTamano(linea.tamanoTicket);
  if (tamano && tamano.unidad !== "un") {
    const piezas = linea.unidadesTicket ?? 1;
    const total = tamano.cantidad * piezas;
    return {
      cantidad: total,
      precio: precioDesdeTotal(linea.precio, total),
      unidad: tamano.unidad,
    };
  }
  const piezas = linea.unidadesTicket ?? tamano?.cantidad ?? null;
  if (piezas && piezas > 0) {
    return { cantidad: piezas, precio: precioDesdeTotal(linea.precio, piezas), unidad: "un" };
  }
  return { cantidad: 1, precio: linea.precio, unidad: "un" };
}

function claveAgrupacion(linea: LineaGasto): string {
  const item =
    linea.item.id > 0
      ? `id:${linea.item.id}`
      : `nombre:${linea.item.nombre.trim().toLowerCase()}`;
  const precio = montoDeLinea(linea.precio).toFixed(2);
  const peso = linea.esPesoDesconocido ? "?" : "";
  return `${item}|${linea.categoriaId}|${linea.unidad}${peso}|${precio}`;
}

function agruparRepetidas(lineas: LineaGasto[]): LineaGasto[] {
  const agrupadas = new Map<string, LineaGasto>();
  for (const linea of lineas) {
    const clave = claveAgrupacion(linea);
    const existente = agrupadas.get(clave);
    if (!existente) {
      agrupadas.set(clave, linea);
      continue;
    }
    agrupadas.set(clave, {
      ...existente,
      cantidad: Number((existente.cantidad + linea.cantidad).toFixed(3)),
    });
  }
  return [...agrupadas.values()];
}

function origenDeTicket(linea: LineaDesdeTicket): OrigenTicket {
  return { nombre: linea.nombreTicket, tamano: linea.tamanoTicket };
}

/**
 * Pasa una línea a la unidad con que se vende su ítem, que es la que manda:
 * cómo se vende un producto es una propiedad del catálogo, no de cada compra.
 * El total de la línea nunca cambia.
 * - kg ↔ L sólo cambia la etiqueta: las dos son cantidad × precio por unidad.
 * - A `un`: una cantidad entera se conserva como piezas ("2 × Leche 1L" que el
 *   ticket leyó como 2 litros son 2 unidades); una fraccionaria (un peso) pasa
 *   a 1 × el total.
 * - De `un` a kg/L: el peso no se conoce, así que queda como peso desconocido,
 *   con el total en el precio y fuera de la comparación de precios, igual que
 *   al tocar "¿No sabés el peso?".
 */
export function aUnidadDelItem(linea: LineaGasto, unidad: UnidadMedida): LineaGasto {
  if (linea.unidad === unidad) return linea;
  if (linea.unidad !== "un" && unidad !== "un") return { ...linea, unidad };

  const total = linea.esPesoDesconocido
    ? montoDeLinea(linea.precio)
    : montoDeLinea(linea.precio) * linea.cantidad;
  const sinPrecio = !(total > 0);

  if (unidad === "un") {
    const piezas =
      !linea.esPesoDesconocido && Number.isInteger(linea.cantidad) && linea.cantidad >= 1
        ? linea.cantidad
        : 1;
    return {
      ...linea,
      unidad,
      cantidad: piezas,
      precio: sinPrecio ? "" : precioDesdeTotal(total, piezas),
      esPesoDesconocido: false,
    };
  }

  return {
    ...linea,
    unidad,
    cantidad: 1,
    precio: sinPrecio ? "" : redondearCentavos(total),
    esPesoDesconocido: true,
    esSobreprecio: false,
    sobreprecioManual: true,
    esPrecioBase: false,
  };
}

export function lineasDesdeTicket(lineas: LineaDesdeTicket[]): LineaGasto[] {
  const convertidas = lineas.map((linea): LineaGasto => {
    if (linea.itemCatalogo) {
      return aUnidadDelItem({
        key: `ticket-${linea.itemCatalogo.id}-${Date.now()}-${contadorItemProvisorio--}`,
        item: linea.itemCatalogo,
        categoriaId: linea.itemCatalogo.categoriaId,
        categoriaNombre: linea.itemCatalogo.categoriaNombre,
        ...camposDesdeTicket(linea),
        esHormiga: linea.esHormiga ?? false,
        esSobreprecio: false,
        sobreprecioManual: false,
        esPrecioBase: false,
        esOferta: false,
        esPesoDesconocido: false,
        sinCatalogo: false,
        bloqueada: linea.bloqueada,
        origenTicket: origenDeTicket(linea),
        aliasRegistrado: linea.aliasTicket
          ? { itemCatalogoId: linea.itemCatalogo.id, texto: linea.aliasTicket }
          : undefined,
      }, linea.itemCatalogo.unidad);
    }

    const categoria = linea.categoriaSugerida ?? CATEGORIA_SIN_ASIGNAR;
    const idProvisorio = contadorItemProvisorio--;
    const campos = camposDesdeTicket(linea);
    return {
      key: `ticket-nuevo-${idProvisorio}`,
      item: {
        id: idProvisorio,
        nombre: linea.nombreTicket,
        marca: null,
        tamano: null,
        descripcion: null,
        categoriaId: categoria.id,
        categoriaNombre: categoria.nombre,
        unidad: campos.unidad,
      },
      categoriaId: categoria.id,
      categoriaNombre: categoria.nombre,
      ...campos,
      esHormiga: false,
      esSobreprecio: false,
      sobreprecioManual: false,
      esPrecioBase: false,
      esOferta: false,
      esPesoDesconocido: false,
      sinCatalogo: false,
      bloqueada: false,
      origenTicket: origenDeTicket(linea),
    };
  });

  return agruparRepetidas(convertidas);
}

/**
 * Deshace la vinculación de una línea de ticket con un ítem del catálogo: le
 * devuelve el nombre y el tamaño con los que el ticket la nombró, y un id
 * provisorio nuevo para que la fila vuelva a mostrar el buscador. Cantidad,
 * precio y unidad no se tocan: los trajo el comprobante, no la vinculación.
 *
 * Sólo tiene sentido sobre una línea con `origenTicket` — una agregada a mano
 * no tiene texto original que restaurar, y ahí quitarla y volver a agregarla
 * sigue siendo el camino.
 */
export function desvincularDeCatalogo(linea: LineaGasto): LineaGasto {
  if (!linea.origenTicket) return linea;
  return {
    ...linea,
    item: {
      id: idItemProvisorio(),
      nombre: linea.origenTicket.nombre,
      marca: null,
      tamano: linea.origenTicket.tamano,
      descripcion: null,
      categoriaId: linea.categoriaId,
      categoriaNombre: linea.categoriaNombre,
      unidad: linea.unidad,
    },
    esSobreprecio: false,
    sobreprecioManual: false,
    esPrecioBase: false,
    esOferta: false,
    genericaEditable: false,
    aliasRegistrado: undefined,
  };
}

/**
 * Reconstruye las líneas de un gasto ya guardado. Una línea que llegó a la base
 * sin `itemCatalogoId` se marca como libre: es la única forma que tenía de
 * haberse guardado, así que su nombre vuelve a ser texto editable en vez de
 * pedir que se la vincule al catálogo.
 *
 * Cada línea conserva la unidad con que se guardó, aunque su ítem se venda hoy
 * de otra forma: es el historial de esa compra, y cambiarla en silencio al
 * abrir el gasto reescribiría números que nadie tocó. La fila ofrece pasarla.
 */
export function lineasDesdeGasto(
  gasto: GastoDetalle,
  abrirGenericas = false
): LineaGasto[] {
  return gasto.items.map((item) => ({
    key: `existente-${item.id}`,
    item: {
      id: item.itemCatalogoId ?? -1,
      nombre: item.itemNombre ?? item.descripcion ?? "Sin detalle",
      marca: item.itemMarca,
      tamano: item.itemTamano,
      descripcion: item.descripcion,
      categoriaId: item.categoriaId,
      categoriaNombre: item.categoriaNombre,
      unidad: item.itemUnidad ?? normalizarUnidad(item.unidad),
    },
    categoriaId: item.categoriaId,
    categoriaNombre: item.categoriaNombre,
    cantidad: item.cantidad,
    precio: item.precio,
    unidad: normalizarUnidad(item.unidad),
    esHormiga: item.esHormiga,
    esSobreprecio: item.esSobreprecio,
    sobreprecioManual: false,
    esPrecioBase: item.esPrecioBase,
    esOferta: item.esOferta,
    esPesoDesconocido: item.esPesoDesconocido,
    sinCatalogo: item.itemCatalogoId == null,
    bloqueada: false,
    genericaEditable:
      abrirGenericas && item.itemNombre === ITEM_PAGO_TARJETA,
  }));
}

/** Línea nueva para un ítem elegido del catálogo, con el precio todavía vacío. */
export function lineaDeCatalogo(item: ItemCatalogoConCategoria): LineaGasto {
  return {
    key: `${item.id}-${Date.now()}`,
    item,
    categoriaId: item.categoriaId,
    categoriaNombre: item.categoriaNombre,
    cantidad: 1,
    precio: "",
    unidad: item.unidad,
    esHormiga: false,
    esSobreprecio: false,
    sobreprecioManual: false,
    esPrecioBase: false,
    esOferta: false,
    esPesoDesconocido: false,
    sinCatalogo: false,
    bloqueada: false,
  };
}

/**
 * Ids de catálogo de las líneas, ordenados y unidos por coma: la clave con la
 * que se piden las referencias de precio y la hormiga heredada. Una línea sin
 * catalogar no entra — su id provisorio no existe en la base.
 */
export function claveIdsDeCatalogo(lineas: LineaGasto[]): string {
  return lineas
    .map((l) => l.item.id)
    .filter((id) => id > 0)
    .sort((a, b) => a - b)
    .join(",");
}

/**
 * Por qué el gasto todavía no se puede guardar, en palabras: con veinte líneas
 * cargadas, encontrar a ojo la que no tiene precio es justo lo que no se le
 * puede pedir al usuario.
 * @returns `null` si se puede guardar.
 */
export function motivoNoGuardable(
  fecha: string,
  hayComercio: boolean,
  lineas: LineaGasto[]
): string | null {
  if (!fecha) return "Falta la fecha del gasto.";
  if (!hayComercio) return "Falta elegir el comercio.";
  if (lineas.length === 0) return "Agregá al menos un ítem.";

  const sinNombre = lineas.filter(
    (l) => l.item.id <= 0 && !l.item.nombre.trim()
  );
  if (sinNombre.length > 0) {
    return sinNombre.length === 1
      ? "Falta el nombre de una de las líneas."
      : `Faltan los nombres de ${sinNombre.length} líneas.`;
  }

  const sinCatalogar = lineas.filter((l) => l.item.id <= 0 && !l.sinCatalogo);
  if (sinCatalogar.length > 0) {
    return sinCatalogar.length === 1
      ? `Falta vincular al catálogo: ${sinCatalogar[0].item.nombre}.`
      : `Faltan vincular al catálogo ${sinCatalogar.length} ítems.`;
  }

  const sinPrecio = lineas.filter((l) => montoDeLinea(l.precio) <= 0);
  if (sinPrecio.length > 0) {
    return sinPrecio.length === 1
      ? `Falta el precio de ${sinPrecio[0].item.nombre}.`
      : `Faltan los precios de ${sinPrecio.length} ítems.`;
  }

  const sinPeso = lineas.filter(
    (l) => l.unidad !== "un" && !l.esPesoDesconocido && !(l.cantidad > 0)
  );
  if (sinPeso.length > 0) {
    return sinPeso.length === 1
      ? `Falta el peso (o el total) de ${sinPeso[0].item.nombre}.`
      : `Falta el peso (o el total) de ${sinPeso.length} ítems.`;
  }
  return null;
}
