import { describe, expect, it } from "vitest";
import {
  parsearComprobantePdfIjserv,
} from "@/lib/cfe/procesadores/ijserv";

const PDF_IJSERV = [
  "2026-09-21",
  "ESTACION EJEMPLO LTDA",
  "ESTACION EJEMPLO LTDA",
  "CALLE FALSA 123",
  "RUT: 210000000019",
  "e-Ticket",
  "A-1234567",
  "CONTADO",
  "CONSUMO FINAL",
  "Producto Cantidad Precio Monto IVA",
  "001001 SUPER 37.500 90.00 3375.00",
  "Tipo moneda: UYU",
  "Total monto no gravado: 3375.00",
  "Tasa mínima IVA: 10.000",
  "Tasa básica IVA: 22.000",
  "TOTAL: 3375.00",
  "Res. Nro.",
  "Puede verificar comprobante en: http://www.ijserv.com/eFactura",
  "Nro. CAE: 90000000000",
  "Código de seguridad: AbC/12",
].join("\n");

describe("parsearComprobantePdfIjserv", () => {
  it("lee emisor, total, moneda e ítems del PDF", () => {
    const detalle = parsearComprobantePdfIjserv(PDF_IJSERV);

    expect(detalle).toMatchObject({
      emisorNombre: "ESTACION EJEMPLO LTDA",
      direccion: "CALLE FALSA 123",
      total: 3375,
      moneda: "UYU",
    });
    expect(detalle.items).toEqual([
      {
        nombre: "SUPER",
        tamano: null,
        unidades: null,
        precio: 3375,
        pesoTicket: null,
        precioPorKiloTicket: null,
      },
    ]);
  });

  it("toma la cantidad como unidades sólo cuando es entera", () => {
    const porUnidad = PDF_IJSERV.replace(
      "001001 SUPER 37.500 90.00 3375.00",
      "002010 COCA COLA 1.5 LT 2.000 110.00 220.00"
    );

    expect(parsearComprobantePdfIjserv(porUnidad).items[0]).toMatchObject({
      nombre: "COCA COLA",
      tamano: "1.5L",
      unidades: 2,
      precio: 220,
    });
  });

  it("lee el monto aunque la fila traiga la columna de IVA", () => {
    const conIva = PDF_IJSERV.replace(
      "001001 SUPER 37.500 90.00 3375.00",
      "002010 GALLETITAS 1.000 180.41 180.41 22.000"
    );

    expect(parsearComprobantePdfIjserv(conIva).items[0]).toMatchObject({
      unidades: 1,
      precio: 180.41,
    });
  });

  it("no toma el bloque de totales como ítems", () => {
    const sinItems = PDF_IJSERV.replace(
      "001001 SUPER 37.500 90.00 3375.00\n",
      ""
    );

    expect(() => parsearComprobantePdfIjserv(sinItems)).toThrow(/no encontrado/i);
  });
});
