import { describe, expect, it } from "vitest";
import {
  parsearComprobanteTaface,
  lineasSinIvaTaface,
} from "@/lib/cfe/procesadores/taface";

function htmlTaface(filas: string[][], total: string): string {
  return [
    `<span id="span_vEMIRZNSOC">Comercio SA</span>`,
    `<span id="span_vTOTMNTTOTAL">${total}</span>`,
    `<input type="hidden" name="Grid1ContainerDataV" value='${JSON.stringify(filas)}'/>`,
  ].join("\n");
}

describe("parsearComprobanteTaface", () => {
  it("le suma el IVA a cada línea cuando vienen netas", () => {
    const html = htmlTaface(
      [
        ["1", "22.000%", "Galletitas", "", "1,00", "UNID", "177,87", "0,00", "177,87"],
        ["2", "10.000%", "Pan", "", "1,00", "UNID", "50,00", "0,00", "50,00"],
      ],
      "272,00"
    );

    expect(parsearComprobanteTaface(html).items.map((i) => i.precio)).toEqual([
      217, 55,
    ]);
  });

  it("deja los importes como vienen cuando ya incluyen IVA, aunque haya un descuento global", () => {
    const html = htmlTaface(
      [
        ["1", "22.000%", "Bermuda", "", "1,00", "UNID", "1590,00", "0,00", "1590,00"],
        ["2", "22.000%", "Remera", "", "1,00", "UNID", "499,00", "0,00", "499,00"],
      ],
      "1789,00"
    );

    expect(parsearComprobanteTaface(html).items.map((i) => i.precio)).toEqual([
      1590, 499,
    ]);
  });

  it("aplica el mismo criterio al precio por kilo de una línea pesada", () => {
    const html = htmlTaface(
      [["1", "10.000%", "Queso", "", "0,500", "KG", "400,00", "0,00", "200,00"]],
      "220,00"
    );

    expect(parsearComprobanteTaface(html).items[0]).toMatchObject({
      precio: 220,
      pesoTicket: 0.5,
      precioPorKiloTicket: 440,
    });
  });
});

describe("lineasSinIvaTaface", () => {
  it("elige la lectura cuya suma queda más cerca del total", () => {
    const lineas = [{ monto: 100, conIva: 122 }];
    expect(lineasSinIvaTaface(lineas, 122)).toBe(true);
    expect(lineasSinIvaTaface(lineas, 100)).toBe(false);
    expect(lineasSinIvaTaface(lineas, 90)).toBe(false);
  });

  it("sin total legible le suma el IVA, como antes", () => {
    expect(lineasSinIvaTaface([{ monto: 100, conIva: 122 }], null)).toBe(true);
    expect(lineasSinIvaTaface([{ monto: 100, conIva: 122 }], NaN)).toBe(true);
  });
});
