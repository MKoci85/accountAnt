import { describe, expect, it } from "vitest";
import {
  parsearComprobantePdfFacturalista,
} from "@/lib/cfe/procesadores/facturalista";

const PDF_FACTURALISTA = [
  "COMERCIO EJEMPLO SA",
  "CALLE FALSA, 123",
  "CIUDAD, Uruguay",
  "RUT EMISOR TIPO DOCUMENTO",
  "210000000019 e-Ticket",
  "SERIE NUMERO FORMA DE PAGO VENCIMIENTO",
  "B 1234567 Contado 16/09/2026",
  "RECEPTOR DOCUMENTO",
  "CONSUMO FINAL",
  "NOMBRE DOMICILIO",
  "FECHA DE DOCUMENTO MONEDA",
  "16/09/2026 Peso Uruguayo",
  "CANT NOMBRE DESCRIPCIÓN PU DESC IMPORTE",
  "1,00 GALLETITAS DULCES 70 GS GALLETITAS DULCES 70 GS 110,00 0,00 110,00",
  "Exp.Servicios 0,00",
  "Subtotal gravado (22%) 90,16 Total iva (22%) 19,84",
  "Subtotal no gravado 0,00 Total a pagar 110,00",
  "Codigo de Seguridad: AbC123",
].join("\n");

describe("parsearComprobantePdfFacturalista", () => {
  it("lee emisor, total, moneda e ítems del PDF", () => {
    const detalle = parsearComprobantePdfFacturalista(PDF_FACTURALISTA);

    expect(detalle).toMatchObject({
      emisorNombre: "COMERCIO EJEMPLO SA",
      direccion: "CALLE FALSA, 123, CIUDAD, Uruguay",
      total: 110,
      moneda: "UYU",
    });
    expect(detalle.items).toEqual([
      {
        nombre: "GALLETITAS DULCES 70 GS",
        tamano: null,
        unidades: null,
        precio: 110,
        pesoTicket: null,
        precioPorKiloTicket: null,
      },
    ]);
  });

  it("colapsa la descripción repetida pero respeta una distinta", () => {
    const conDescripcionPropia = PDF_FACTURALISTA.replace(
      "GALLETITAS DULCES 70 GS GALLETITAS DULCES 70 GS",
      "COCA COLA RETORNABLE FRIA 1,5 LT"
    );

    expect(
      parsearComprobantePdfFacturalista(conDescripcionPropia).items[0]
    ).toMatchObject({ nombre: "COCA COLA RETORNABLE FRIA", tamano: "1.5L" });
  });

  it("no toma el bloque de totales como ítems", () => {
    const sinItems = PDF_FACTURALISTA.replace(
      "1,00 GALLETITAS DULCES 70 GS GALLETITAS DULCES 70 GS 110,00 0,00 110,00\n",
      ""
    );

    expect(() => parsearComprobantePdfFacturalista(sinItems)).toThrow(
      /no encontrado/i
    );
  });
});
