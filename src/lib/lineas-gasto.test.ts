import { describe, expect, it } from "vitest";
import {
  aUnidadDelItem,
  aplicarHormigaHeredada,
  desvincularDeCatalogo,
  esLineaDeServicio,
  idItemProvisorio,
  lineaLibreNueva,
  lineasDesdeTicket,
  normalizarLineasDeServicio,
  pesoDesdeTotal,
  type LineaGasto,
} from "@/lib/lineas-gasto";
import type { Categoria, LineaDesdeTicket } from "@/db/tipos";

function categoria(id: number, nombre: string, esServicio = false): Categoria {
  return { id, nombre, color: null, descripcion: null, esServicio };
}

const ALMACEN = categoria(1, "Almacén");
const SERVICIOS = categoria(2, "Servicios", true);

function linea(parcial: Partial<LineaGasto> = {}): LineaGasto {
  return {
    key: "k1",
    item: {
      id: 10,
      nombre: "Leche",
      marca: null,
      tamano: "1L",
      descripcion: null,
      categoriaId: ALMACEN.id,
      categoriaNombre: ALMACEN.nombre,
      unidad: "un",
    },
    categoriaId: ALMACEN.id,
    categoriaNombre: ALMACEN.nombre,
    cantidad: 1,
    precio: 55,
    unidad: "un",
    esHormiga: false,
    esSobreprecio: false,
    sobreprecioManual: false,
    esPrecioBase: false,
    esOferta: false,
    esPesoDesconocido: false,
    sinCatalogo: false,
    bloqueada: false,
    ...parcial,
  };
}

function delTicket(parcial: Partial<LineaDesdeTicket> = {}): LineaDesdeTicket {
  return {
    nombreTicket: "Leche",
    precio: 100,
    tamanoTicket: null,
    unidadesTicket: null,
    pesoTicket: null,
    precioPorKiloTicket: null,
    itemCatalogo: null,
    categoriaSugerida: ALMACEN,
    bloqueada: false,
    ...parcial,
  };
}

describe("pesoDesdeTotal", () => {
  it("divide el total por el precio por kilo", () => {
    expect(pesoDesdeTotal(250, 500)).toBe(0.5);
  });

  it("usa los decimales justos para que peso × precio vuelva al total al centavo", () => {
    const peso = pesoDesdeTotal(250, 389);
    expect(peso).not.toBeNull();
    expect(Math.abs((peso as number) * 389 - 250)).toBeLessThan(0.005);
    expect(pesoDesdeTotal(194.5, 389)).toBe(0.5);
  });

  it("no inventa un peso si falta el total o el precio por kilo", () => {
    expect(pesoDesdeTotal("", 389)).toBeNull();
    expect(pesoDesdeTotal(250, "")).toBeNull();
    expect(pesoDesdeTotal(0, 389)).toBeNull();
    expect(pesoDesdeTotal(250, 0)).toBeNull();
  });
});

describe("esLineaDeServicio", () => {
  it("decide por la categoría de la línea, no por el ítem", () => {
    const cats = [ALMACEN, SERVICIOS];
    expect(esLineaDeServicio(linea({ categoriaId: SERVICIOS.id }), cats)).toBe(true);
    expect(esLineaDeServicio(linea({ categoriaId: ALMACEN.id }), cats)).toBe(false);
  });
});

describe("lineaLibreNueva", () => {
  it("nace marcada como libre, que es lo que la exime de vincularse al catálogo", () => {
    const nueva = lineaLibreNueva(SERVICIOS);
    expect(nueva.sinCatalogo).toBe(true);
    expect(nueva.item.id).toBeLessThanOrEqual(0);
    expect(nueva.item.nombre).toBe("");
    expect(nueva.categoriaId).toBe(SERVICIOS.id);
    expect(nueva.cantidad).toBe(1);
    expect(nueva.unidad).toBe("un");
    expect(nueva.precio).toBe("");
  });
});

describe("normalizarLineasDeServicio", () => {
  const cats = [ALMACEN, SERVICIOS];

  it("colapsa 3 × $500 en 1 × $1.500 conservando la plata", () => {
    const { lineas, convertidas } = normalizarLineasDeServicio(
      [linea({ categoriaId: SERVICIOS.id, cantidad: 3, precio: 500 })],
      cats
    );
    expect(lineas[0]).toMatchObject({ cantidad: 1, unidad: "un", precio: 1500 });
    expect(convertidas).toEqual([
      { nombre: "Leche", cantidad: 3, unidad: "un", precio: 500, importe: 1500 },
    ]);
  });

  it("no toca las líneas que no son de servicio", () => {
    const original = linea({ cantidad: 3, precio: 500, unidad: "kg" });
    const { lineas, convertidas } = normalizarLineasDeServicio([original], cats);
    expect(lineas[0]).toBe(original);
    expect(convertidas).toEqual([]);
  });

  it("no reporta como convertida una línea de servicio que ya estaba normalizada", () => {
    const original = linea({ categoriaId: SERVICIOS.id, cantidad: 1, precio: 900 });
    const { lineas, convertidas } = normalizarLineasDeServicio([original], cats);
    expect(lineas[0]).toBe(original);
    expect(convertidas).toEqual([]);
  });

  it("normaliza también la unidad de una línea de servicio por peso", () => {
    const { lineas } = normalizarLineasDeServicio(
      [linea({ categoriaId: SERVICIOS.id, cantidad: 0.5, precio: 300, unidad: "kg" })],
      cats
    );
    expect(lineas[0]).toMatchObject({ cantidad: 1, unidad: "un", precio: 150 });
  });

  it("toma el precio como total cuando el peso es desconocido", () => {
    const { lineas, convertidas } = normalizarLineasDeServicio(
      [
        linea({
          categoriaId: SERVICIOS.id,
          cantidad: 1,
          precio: 640,
          unidad: "kg",
          esPesoDesconocido: true,
        }),
      ],
      cats
    );
    expect(lineas[0]).toMatchObject({ precio: 640, esPesoDesconocido: false, unidad: "un" });
    expect(convertidas[0].importe).toBe(640);
  });

  it("redondea a centavos en vez de arrastrar el resto de coma flotante", () => {
    const { lineas } = normalizarLineasDeServicio(
      [linea({ categoriaId: SERVICIOS.id, cantidad: 3, precio: 0.1 })],
      cats
    );
    expect(lineas[0].precio).toBe(0.3);
  });
});

describe("lineasDesdeTicket", () => {
  it("reparte el total del renglón entre las unidades: 2 Leche $110 es 2 × $55", () => {
    const [l] = lineasDesdeTicket([
      delTicket({ nombreTicket: "Leche", precio: 110, unidadesTicket: 2 }),
    ]);
    expect(l).toMatchObject({ cantidad: 2, precio: 55, unidad: "un" });
  });

  it("usa el peso del ticket como cantidad y deriva el precio por kilo", () => {
    const [l] = lineasDesdeTicket([delTicket({ precio: 160, pesoTicket: 0.4 })]);
    expect(l.unidad).toBe("kg");
    expect(l.cantidad).toBe(0.4);
    expect(l.precio).toBeCloseTo(400, 6);
  });

  it("prefiere el precio por kilo impreso antes que dividir", () => {
    const [l] = lineasDesdeTicket([
      delTicket({ precio: 160, pesoTicket: 0.4, precioPorKiloTicket: 399 }),
    ]);
    expect(l.precio).toBe(399);
  });

  it("deduce el peso cuando solo viene el precio por kilo", () => {
    const [l] = lineasDesdeTicket([delTicket({ precio: 217, precioPorKiloTicket: 434 })]);
    expect(l).toMatchObject({ cantidad: 0.5, precio: 434, unidad: "kg" });
  });

  it("multiplica el tamaño del envase por las piezas: 2 × 1.5L es 3 L", () => {
    const [l] = lineasDesdeTicket([
      delTicket({ precio: 300, tamanoTicket: "1.5L", unidadesTicket: 2 }),
    ]);
    expect(l).toMatchObject({ cantidad: 3, precio: 100, unidad: "L" });
  });

  it("cae en 1 unidad al precio del renglón cuando el ticket no dice nada", () => {
    const [l] = lineasDesdeTicket([delTicket({ precio: 90 })]);
    expect(l).toMatchObject({ cantidad: 1, precio: 90, unidad: "un" });
  });

  it("agrupa el mismo ítem escaneado dos veces sumando la cantidad", () => {
    const lineas = lineasDesdeTicket([
      delTicket({ nombreTicket: "Coca Cola 1.5L", precio: 120 }),
      delTicket({ nombreTicket: "Coca Cola 1.5L", precio: 120 }),
    ]);
    expect(lineas).toHaveLength(1);
    expect(lineas[0].cantidad).toBe(2);
  });

  it("no agrupa el mismo ítem a distinto precio: son decisiones de compra distintas", () => {
    const lineas = lineasDesdeTicket([
      delTicket({ nombreTicket: "Coca Cola 1.5L", precio: 120 }),
      delTicket({ nombreTicket: "Coca Cola 1.5L", precio: 95 }),
    ]);
    expect(lineas).toHaveLength(2);
  });

  it("no agrupa líneas de distinta unidad ni de distinta categoría", () => {
    expect(
      lineasDesdeTicket([
        delTicket({ nombreTicket: "Queso", precio: 200 }),
        delTicket({ nombreTicket: "Queso", precio: 200, pesoTicket: 1 }),
      ])
    ).toHaveLength(2);

    expect(
      lineasDesdeTicket([
        delTicket({ nombreTicket: "Alcohol", precio: 80 }),
        delTicket({
          nombreTicket: "Alcohol",
          precio: 80,
          categoriaSugerida: categoria(3, "Farmacia"),
        }),
      ])
    ).toHaveLength(2);
  });

  it("nunca marca una línea como libre, tenga el id provisorio que tenga", () => {
    const lineas = lineasDesdeTicket([
      delTicket({ nombreTicket: "Algo raro" }),
      delTicket({ nombreTicket: "Otra cosa" }),
    ]);
    expect(lineas.map((l) => l.sinCatalogo)).toEqual([false, false]);
  });

  it("manda a Sin asignar el ítem sin catálogo ni categoría sugerida", () => {
    const [l] = lineasDesdeTicket([
      delTicket({ nombreTicket: "Algo raro", categoriaSugerida: null }),
    ]);
    expect(l.categoriaNombre).toBe("Sin asignar");
    expect(l.item.nombre).toBe("Algo raro");
    expect(l.item.id).toBeLessThan(0);
  });

  it("conserva el ítem del catálogo y su categoría cuando el renglón ya resolvió", () => {
    const [l] = lineasDesdeTicket([
      delTicket({
        itemCatalogo: {
          id: 42,
          nombre: "Leche Conaprole 1L",
          marca: "Conaprole",
          tamano: "1L",
          descripcion: null,
          categoriaId: 5,
          categoriaNombre: "Lácteos",
          unidad: "un",
        },
        bloqueada: true,
      }),
    ]);
    expect(l.item.id).toBe(42);
    expect(l.categoriaId).toBe(5);
    expect(l.bloqueada).toBe(true);
  });
});

describe("la unidad la decide el ítem", () => {
  const itemDe = (unidad: "un" | "kg" | "L") => ({
    id: 7,
    nombre: "Producto",
    marca: null,
    tamano: null,
    descripcion: null,
    categoriaId: ALMACEN.id,
    categoriaNombre: ALMACEN.nombre,
    unidad,
  });

  it("un ítem por kilo sin peso en el ticket queda como peso desconocido, con el total", () => {
    const [l] = lineasDesdeTicket([
      delTicket({ precio: 300, unidadesTicket: 2, itemCatalogo: itemDe("kg") }),
    ]);
    expect(l).toMatchObject({ unidad: "kg", cantidad: 1, precio: 300, esPesoDesconocido: true });
  });

  it("un ítem por kilo con peso en el ticket usa el peso", () => {
    const [l] = lineasDesdeTicket([
      delTicket({ precio: 195, pesoTicket: 0.3, itemCatalogo: itemDe("kg") }),
    ]);
    expect(l).toMatchObject({ unidad: "kg", cantidad: 0.3, precio: 650, esPesoDesconocido: false });
  });

  it("un ítem por unidad conserva las piezas aunque el ticket las lea como litros", () => {
    const [l] = lineasDesdeTicket([
      delTicket({ precio: 110, tamanoTicket: "1L", unidadesTicket: 2, itemCatalogo: itemDe("un") }),
    ]);
    expect(l).toMatchObject({ unidad: "un", cantidad: 2, precio: 55 });
  });

  it("pasar una línea por peso a unidad conserva el total", () => {
    const l = aUnidadDelItem(linea({ unidad: "kg", cantidad: 0.35, precio: 600 }), "un");
    expect(l).toMatchObject({ unidad: "un", cantidad: 1, precio: 210 });
  });

  it("kg y L sólo cambian la etiqueta", () => {
    const l = aUnidadDelItem(linea({ unidad: "kg", cantidad: 1.5, precio: 80 }), "L");
    expect(l).toMatchObject({ unidad: "L", cantidad: 1.5, precio: 80 });
  });
});

describe("precio unitario desde el total de la línea", () => {
  it("usa los decimales justos para que cantidad × precio vuelva al total", () => {
    const [l] = lineasDesdeTicket([delTicket({ precio: 85, unidadesTicket: 6 })]);
    expect(l.cantidad).toBe(6);
    expect(l.precio).toBe(14.167);
    expect(Math.abs((l.precio as number) * 6 - 85)).toBeLessThan(0.005);
  });
});

describe("origenTicket", () => {
  it("guarda el texto del ticket aunque el renglón ya haya resuelto contra el catálogo", () => {
    const [l] = lineasDesdeTicket([
      delTicket({
        nombreTicket: "COCA COLA 1,5 LT RET",
        tamanoTicket: "1,5 LT",
        itemCatalogo: {
          id: 42,
          nombre: "Coca Cola 1.5L",
          marca: "Coca Cola",
          tamano: "1.5L",
          descripcion: null,
          categoriaId: 5,
          categoriaNombre: "Bebidas",
          unidad: "un",
        },
      }),
    ]);
    expect(l.origenTicket).toEqual({
      nombre: "COCA COLA 1,5 LT RET",
      tamano: "1,5 LT",
    });
  });

  it("anota el alias por el que se reconoció la línea, para olvidarlo al desvincular", () => {
    const item = {
      id: 42,
      nombre: "Coca Cola 1.5L",
      marca: null,
      tamano: null,
      descripcion: null,
      categoriaId: 5,
      categoriaNombre: "Bebidas",
      unidad: "un" as const,
    };
    const [porAlias, porNombre] = lineasDesdeTicket([
      delTicket({ nombreTicket: "COCA 1,5", itemCatalogo: item, aliasTicket: "COCA 1,5", precio: 90 }),
      delTicket({ nombreTicket: "Coca Cola 1.5L", itemCatalogo: item, aliasTicket: null, precio: 95 }),
    ]);
    expect(porAlias.aliasRegistrado).toEqual({ itemCatalogoId: 42, texto: "COCA 1,5" });
    expect(porNombre.aliasRegistrado).toBeUndefined();
  });
});

describe("idItemProvisorio", () => {
  it("nunca repite un id, para que dos líneas sin catalogar no se confundan", () => {
    const ids = [idItemProvisorio(), idItemProvisorio(), idItemProvisorio()];
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toBeLessThan(0);
  });
});

describe("desvincularDeCatalogo", () => {
  const vinculada = linea({
    item: {
      id: 42,
      nombre: "Coca Cola 1.5L",
      marca: "Coca Cola",
      tamano: "1.5L",
      descripcion: null,
      categoriaId: 5,
      categoriaNombre: "Bebidas",
      unidad: "un",
    },
    cantidad: 2,
    precio: 130,
    unidad: "un",
    origenTicket: { nombre: "COCA COLA 1,5 LT RET", tamano: "1,5 LT" },
    aliasRegistrado: { itemCatalogoId: 42, texto: "COCA COLA 1,5 LT RET" },
  });

  it("devuelve el texto del ticket y un id provisorio, para que reaparezca el buscador", () => {
    const l = desvincularDeCatalogo(vinculada);
    expect(l.item.nombre).toBe("COCA COLA 1,5 LT RET");
    expect(l.item.tamano).toBe("1,5 LT");
    expect(l.item.marca).toBeNull();
    expect(l.item.id).toBeLessThan(0);
  });

  it("no toca lo que trajo el comprobante: cantidad, precio y unidad", () => {
    const l = desvincularDeCatalogo(vinculada);
    expect(l.cantidad).toBe(2);
    expect(l.precio).toBe(130);
    expect(l.unidad).toBe("un");
  });

  it("limpia el estado que dependía del ítem vinculado", () => {
    const l = desvincularDeCatalogo(
      linea({
        ...vinculada,
        esSobreprecio: true,
        esPrecioBase: true,
        esOferta: true,
      })
    );
    expect(l.esSobreprecio).toBe(false);
    expect(l.esPrecioBase).toBe(false);
    expect(l.esOferta).toBe(false);
    expect(l.aliasRegistrado).toBeUndefined();
  });

  it("no hace nada sobre una línea agregada a mano: no hay texto original que restaurar", () => {
    const aMano = linea({ origenTicket: undefined });
    expect(desvincularDeCatalogo(aMano)).toBe(aMano);
  });
});

describe("aplicarHormigaHeredada", () => {
  const COMERCIO = 7;

  it("marca la línea cuyo ítem ya fue hormiga en ese comercio", () => {
    const [l] = aplicarHormigaHeredada([linea()], COMERCIO, new Set([10]));
    expect(l.esHormiga).toBe(true);
    expect(l.hormigaHeredada).toEqual({ emisorId: COMERCIO, itemId: 10 });
  });

  it("no toca un ítem sin antecedente, ni una marca puesta a mano", () => {
    const lineas = [linea(), linea({ key: "k2", esHormiga: true })];
    expect(aplicarHormigaHeredada(lineas, COMERCIO, new Set())).toBe(lineas);
  });

  it("se aplica una sola vez: desmarcar esta compra no se pisa", () => {
    const [marcada] = aplicarHormigaHeredada([linea()], COMERCIO, new Set([10]));
    const desmarcada = [{ ...marcada, esHormiga: false }];
    expect(aplicarHormigaHeredada(desmarcada, COMERCIO, new Set([10]))).toBe(
      desmarcada
    );
  });

  it("al cambiar de comercio retira la marca heredada y vuelve a decidir", () => {
    const heredadas = aplicarHormigaHeredada([linea()], COMERCIO, new Set([10]));
    const [sinAntecedente] = aplicarHormigaHeredada(heredadas, 8, new Set());
    expect(sinAntecedente.esHormiga).toBe(false);
    expect(sinAntecedente.hormigaHeredada).toBeUndefined();

    const [conAntecedente] = aplicarHormigaHeredada(heredadas, 8, new Set([10]));
    expect(conAntecedente.esHormiga).toBe(true);
    expect(conAntecedente.hormigaHeredada).toEqual({ emisorId: 8, itemId: 10 });
  });

  it("sin comercio elegido no hereda nada", () => {
    const lineas = [linea()];
    expect(aplicarHormigaHeredada(lineas, null, new Set([10]))).toBe(lineas);
  });
});
