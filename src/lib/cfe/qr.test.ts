import { describe, expect, it } from "vitest";
import {
  parsearQR,
  fechaISODesdeQR,
  linkCfeEnTexto,
  montoDesdeQR,
  detalleCorrespondeAlQR,
} from "@/lib/cfe/qr";

const PAYLOAD = "212345670012,101,A,1234,500.00,2026-09-03,ABC123";

describe("parsearQR", () => {
  it("lee los siete campos del CFE uruguayo", () => {
    expect(parsearQR(PAYLOAD)).toEqual({
      ruc: "212345670012",
      tipoCfe: "101",
      serie: "A",
      numero: "1234",
      monto: "500.00",
      fecha: "2026-09-03",
      hash: "ABC123",
    });
  });

  it("descarta el prefijo de la URL de consulta de DGI", () => {
    const url = `https://www.efactura.dgi.gub.uy/consultaQRPublica/qr?${PAYLOAD}`;
    expect(parsearQR(url)).toEqual(parsearQR(PAYLOAD));
  });

  it("decodifica el payload escapado y recorta los espacios de cada campo", () => {
    const qr = parsearQR("212345670012,101,%20A%20,1234,500.00,2026-09-03,ABC%2B123");
    expect(qr.serie).toBe("A");
    expect(qr.hash).toBe("ABC+123");
  });

  it("acepta el link impreso en el ticket copiado en varios renglones", () => {
    const copiado =
      "https://www.efactura.dgi.gub.uy/consultaQR/cfe?21\n2345670012,101,A,1234,500.00,2026-09-03,AB\r\n  C%2B123";
    expect(parsearQR(copiado)).toEqual({ ...parsearQR(PAYLOAD), hash: "ABC+123" });
  });

  it("rechaza un QR que no sea de un CFE", () => {
    expect(() => parsearQR("https://ejemplo.com")).toThrow(/formato esperado/);
    expect(() => parsearQR("212345670012,101,A")).toThrow(/formato esperado/);
    expect(() => parsearQR(`${PAYLOAD},sobrante`)).toThrow(/formato esperado/);
  });

  it("rechaza un QR con un campo vacío en vez de devolverlo a medias", () => {
    expect(() => parsearQR("212345670012,101,,1234,500.00,2026-09-03,ABC123")).toThrow(
      /formato esperado/
    );
  });
});

describe("linkCfeEnTexto", () => {
  const LINK = `https://www.efactura.dgi.gub.uy/consultaQR/cfe?${PAYLOAD}`;

  it("encuentra el link solo o con texto alrededor", () => {
    expect(linkCfeEnTexto(LINK)).toBe(LINK);
    expect(linkCfeEnTexto(`Compra de hoy:\n${LINK}\ncargala, por favor`)).toBe(LINK);
  });

  it("acepta el link con las comas escapadas", () => {
    const link = LINK.replaceAll(",", "%2C");
    expect(parsearQR(linkCfeEnTexto(link)!)).toEqual(parsearQR(PAYLOAD));
  });

  it("une un link cortado en renglones", () => {
    expect(linkCfeEnTexto(LINK.replace("1234,", "12\n34,"))).toBe(LINK);
  });

  it("devuelve también uno incompleto, que no es una pregunta para el asistente", () => {
    const link = "https://www.efactura.dgi.gub.uy/consultaQR/cfe?212345670012,101";
    expect(linkCfeEnTexto(link)).toBe(link);
  });

  it("una pregunta u otro link no son un comprobante", () => {
    expect(linkCfeEnTexto("¿cuánto gasté en 2026, en enero, en café?")).toBeNull();
    expect(linkCfeEnTexto("https://ejemplo.com/consultaQR/cfe?1,2,3,4,5,6,7")).toBeNull();
    expect(linkCfeEnTexto("¿qué es www.dgi.gub.uy?")).toBeNull();
  });
});

describe("fechaISODesdeQR", () => {
  it("lee los tres formatos en que los emisores escriben la fecha", () => {
    expect(fechaISODesdeQR("27/05/2024")).toBe("2024-05-27");
    expect(fechaISODesdeQR("3/9/2026")).toBe("2026-09-03");
    expect(fechaISODesdeQR("20240527")).toBe("2024-05-27");
    expect(fechaISODesdeQR("2026-09-03")).toBe("2026-09-03");
  });

  it("devuelve null en vez de armar una fecha con lo que no entiende", () => {
    expect(fechaISODesdeQR("27-05-2024")).toBeNull();
    expect(fechaISODesdeQR("20241327")).toBeNull();
    expect(fechaISODesdeQR("31/02/2026")).toBeNull();
    expect(fechaISODesdeQR("")).toBeNull();
  });
});

describe("montoDesdeQR", () => {
  it("lee el monto con punto decimal y descarta lo que no es un importe", () => {
    expect(montoDesdeQR("1753.40")).toBe(1753.4);
    expect(montoDesdeQR("0")).toBeNull();
    expect(montoDesdeQR("1.753,40")).toBeNull();
  });
});

describe("detalleCorrespondeAlQR", () => {
  const datos = parsearQR(PAYLOAD);
  const item = {
    nombre: "PAN",
    tamano: null,
    unidades: 1,
    precio: 500,
    pesoTicket: null,
    precioPorKiloTicket: null,
  };
  const detalle = (items: (typeof item)[], total: number | null) => ({
    emisorNombre: "COMERCIO",
    direccion: null,
    items,
    total,
    moneda: null,
  });

  it("acepta ítems con el total del QR, o sólo el total si no trajo ítems", () => {
    expect(detalleCorrespondeAlQR(detalle([item], 500.4), datos)).toBe(true);
    expect(detalleCorrespondeAlQR(detalle([], 500), datos)).toBe(true);
  });

  it("rechaza un total distinto aunque traiga ítems", () => {
    expect(detalleCorrespondeAlQR(detalle([item], 750), datos)).toBe(false);
  });

  it("rechaza una respuesta vacía, que es cómo algunos dicen que no lo conocen", () => {
    expect(detalleCorrespondeAlQR(detalle([], null), datos)).toBe(false);
    expect(detalleCorrespondeAlQR(detalle([], Number.NaN), datos)).toBe(false);
  });
});
