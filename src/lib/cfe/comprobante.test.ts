import { describe, expect, it } from "vitest";
import {
  parsearNombreItem,
  parsearMontoFlexible,
} from "@/lib/cfe/comprobante";

describe("parsearNombreItem", () => {
  it("separa el peso o volumen que el POS pega al nombre, normalizado a la unidad base", () => {
    expect(parsearNombreItem("COCA COLA 1.5L")).toEqual({
      nombre: "COCA COLA",
      tamano: "1.5L",
      unidades: null,
    });
    expect(parsearNombreItem("MANZANA 500 GR")).toEqual({
      nombre: "MANZANA",
      tamano: "0.5kg",
      unidades: null,
    });
    expect(parsearNombreItem("AGUA 330ML")).toMatchObject({ tamano: "0.33L" });
  });

  it("acepta la coma decimal y el decimal sin cero adelante", () => {
    expect(parsearNombreItem("QUESO 0,250 KG")).toMatchObject({ tamano: "0.25kg" });
    expect(parsearNombreItem("JAMON .5KG")).toMatchObject({ tamano: "0.5kg" });
  });

  it("separa el conteo de piezas, que no es un tamaño", () => {
    expect(parsearNombreItem("HUEVOS X6")).toEqual({
      nombre: "HUEVOS",
      tamano: null,
      unidades: 6,
    });
    expect(parsearNombreItem("YOGUR PACK 4 UN")).toMatchObject({ unidades: 4 });
  });

  it("no parsea una medida que se coma todo el nombre", () => {
    expect(parsearNombreItem("500 GR")).toMatchObject({ nombre: "500 GR", tamano: null });
  });
});

describe("parsearMontoFlexible", () => {
  it("lee el mismo monto con cualquiera de las dos convenciones", () => {
    expect(parsearMontoFlexible("1285,00")).toBe(1285);
    expect(parsearMontoFlexible("1.285,00")).toBe(1285);
    expect(parsearMontoFlexible("1,285.00")).toBe(1285);
    expect(parsearMontoFlexible("1285.00")).toBe(1285);
    expect(parsearMontoFlexible("1.234.567,89")).toBe(1234567.89);
  });

  it("toma tres dígitos después del separador como miles, no como decimales", () => {
    expect(parsearMontoFlexible("1.285")).toBe(1285);
    expect(parsearMontoFlexible("630")).toBe(630);
    expect(parsearMontoFlexible("630,5")).toBe(630.5);
  });

  it("devuelve null para lo que no es un monto", () => {
    expect(parsearMontoFlexible("")).toBeNull();
    expect(parsearMontoFlexible(".,")).toBeNull();
    expect(parsearMontoFlexible("abc")).toBeNull();
  });
});
