import { describe, expect, it } from "vitest";
import {
  parsearItemsPdfUcfe,
  parsearResultadoUcfe,
  totalPdfUcfe,
} from "@/lib/cfe/procesadores/ucfe";

const PDF_UCFE = [
  "Subtotal gravado (22%): 516,40 Total IVA (22%): 113,60",
  "TOTAL A PAGAR: 630,00",
  "Descripción Uni * P. Unitario $ Desc Rec Cantidad Importe $",
  "Kids U 3 236,07 0,00 0,00 1 236,07",
  "Caliente U 3 280,33 0,00 0,00 1 280,33",
  "* 3- IVA tasa básica",
  "Código de seguridad: vizq0E",
].join("\n");

describe("parsearItemsPdfUcfe", () => {
  it("lee el nombre en la misma línea que la fila y suma el IVA a líneas netas", () => {
    const items = parsearItemsPdfUcfe(PDF_UCFE);

    expect(items.map((i) => i.nombre)).toEqual(["Kids", "Caliente"]);
    expect(items.map((i) => i.precio)).toEqual([288.01, 342]);
    expect(items.reduce((acc, i) => acc + i.precio, 0)).toBeCloseTo(630, 1);
  });

  it("no toca los importes cuando ya suman el total", () => {
    const items = parsearItemsPdfUcfe(
      PDF_UCFE.replace("630,00", "516,40")
    );

    expect(items.map((i) => i.precio)).toEqual([236.07, 280.33]);
  });

  it("sigue leyendo el nombre en líneas aparte", () => {
    const items = parsearItemsPdfUcfe(
      [
        "TOTAL A PAGAR: 100,00",
        "Descripción Uni * P. Unitario $ Desc Rec Cantidad Importe $",
        "Leche entera",
        "UN 1 50,00 0,00 0,00 2 100,00",
      ].join("\n")
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ nombre: "Leche entera", precio: 100 });
  });
});

const htmlUcfe = (total: string) =>
  `<h3>PANADERIA EJEMPLO SA - RUT: 210000000019</h3>
   <p>Moneda: Peso Uruguayo<br/>Monto total a pagar: ${total}<br/></p>`;

describe("parsearResultadoUcfe", () => {
  it("lee emisor, moneda y un total de menos de mil", () => {
    expect(parsearResultadoUcfe(htmlUcfe("630,00"))).toEqual({
      emisorNombre: "PANADERIA EJEMPLO SA",
      total: 630,
      moneda: "UYU",
    });
  });

  it("deja el total en null, nunca en NaN, si no lo puede leer", () => {
    expect(parsearResultadoUcfe(htmlUcfe(".,")).total).toBeNull();
    expect(parsearResultadoUcfe("<p>otra cosa</p>")).toEqual({
      emisorNombre: "Comercio desconocido",
      total: null,
      moneda: null,
    });
  });
});

describe("totalPdfUcfe", () => {
  it("lee el total impreso, con o sin miles", () => {
    expect(totalPdfUcfe(PDF_UCFE)).toBe(630);
    expect(totalPdfUcfe("TOTAL A PAGAR: 1.285,00")).toBe(1285);
  });

  it("devuelve null si no está o no es un número", () => {
    expect(totalPdfUcfe("sin total")).toBeNull();
    expect(totalPdfUcfe("TOTAL A PAGAR: .,")).toBeNull();
  });
});
