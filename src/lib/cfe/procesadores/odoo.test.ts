import { describe, expect, it } from "vitest";
import {
  parsearComprobantePdfOdoo,
  sinTextoDuplicado,
} from "@/lib/cfe/procesadores/odoo";

const PDF_ODOO = [
  "CAJA 3",
  "CALLE FALSA 123 LOCAL",
  "CENTRO COMERCIAL",
  "MONTEVIDEO",
  "TIENDA EJEMPLO SAS RUT 210000000019",
  "www.ejemplo.com.uy",
  "TIPO: E-TICKET 101 NRO: 1234567",
  "SERIE: A PAGO: CONTADO",
  "CLIENTE: JUAN PEREZ / 1.234.567-8",
  "FECHA: 14/10/2026 HORA: 12:45:04 PM",
  "MONEDA: UYU",
  "CANT ARTÍCULO PRECIO DTO TOTAL",
  "1.0 SKU-0001-01 1220.0 1220.0",
  "Ojotas de playa con tira",
  "NETO 1000.00 $ SUBTOTAL 1220.0 $",
  "IVA 220.00 $ DESCUENTO 0.0 $",
  "TOTAL 1220.0 $",
  "Debito 1220.0 $",
].join("\n");

describe("parsearComprobantePdfOdoo", () => {
  it("lee emisor, total, moneda e ítems del PDF", () => {
    const detalle = parsearComprobantePdfOdoo(PDF_ODOO);

    expect(detalle).toMatchObject({
      emisorNombre: "TIENDA EJEMPLO SAS",
      direccion: "CALLE FALSA 123 LOCAL, CENTRO COMERCIAL, MONTEVIDEO",
      total: 1220,
      moneda: "UYU",
    });
    expect(detalle.items).toEqual([
      {
        nombre: "Ojotas de playa con tira",
        tamano: null,
        unidades: 1,
        precio: 1220,
        pesoTicket: null,
        precioPorKiloTicket: null,
      },
    ]);
  });

  it("toma el total de la línea aunque traiga descuento, y junta la descripción partida", () => {
    const conDescuento = PDF_ODOO.replace(
      "1.0 SKU-0001-01 1220.0 1220.0\nOjotas de playa con tira",
      [
        "2.0 REM-001 800.0 160.0 1440.0",
        "Remera manga corta",
        "estampada",
        "1.0 MED-002 250.0 250.0",
        "Medias",
      ].join("\n")
    );

    expect(parsearComprobantePdfOdoo(conDescuento).items).toMatchObject([
      { nombre: "Remera manga corta estampada", unidades: 2, precio: 1440 },
      { nombre: "Medias", unidades: 1, precio: 250 },
    ]);
  });

  it("usa el código cuando la línea no trae descripción", () => {
    const sinDescripcion = PDF_ODOO.replace(
      "Ojotas de playa con tira\n",
      ""
    );

    expect(parsearComprobantePdfOdoo(sinDescripcion).items[0].nombre).toBe(
      "SKU-0001-01"
    );
  });

  it("no toma el bloque de totales como ítems", () => {
    const sinItems = PDF_ODOO.replace(
      "1.0 SKU-0001-01 1220.0 1220.0\nOjotas de playa con tira\n",
      ""
    );

    expect(() => parsearComprobantePdfOdoo(sinItems)).toThrow(/no encontrado/i);
  });
});

describe("sinTextoDuplicado", () => {
  it("deja una sola copia de la negrita impresa dos veces", () => {
    expect(sinTextoDuplicado("CANTCANT")).toBe("CANT");
    expect(sinTextoDuplicado("IVA AL DÍA.IVA AL DÍA.")).toBe("IVA AL DÍA.");
  });

  it("no toca un texto que no son dos copias idénticas", () => {
    expect(sinTextoDuplicado("1220.0")).toBe("1220.0");
    expect(sinTextoDuplicado("TOTAL")).toBe("TOTAL");
  });
});
