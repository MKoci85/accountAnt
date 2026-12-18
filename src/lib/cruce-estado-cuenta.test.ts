import { describe, expect, it } from "vitest";
import {
  cruzarExactos,
  gastoParecido,
  type GastoACruzar,
  type LineaACruzar,
} from "@/lib/cruce-estado-cuenta";

const linea = (
  indice: number,
  fecha: string,
  montoPesos: number,
  emisorId: number | null = null,
  descripcion = "COMERCIO"
): LineaACruzar => ({ indice, fechas: [fecha], montoPesos, emisorId, descripcion });

const gasto = (
  id: number,
  fecha: string,
  total: number,
  emisorId = 1,
  textos: string[] = ["Comercio"]
): GastoACruzar => ({ id, fecha, total, emisorId, textos });

describe("cruzarExactos", () => {
  it("cruza por fecha ±1 día e importe ±$2", () => {
    const usados = new Set<number>();
    const r = cruzarExactos(
      [linea(0, "2026-12-04", 500), linea(1, "2026-12-04", 800)],
      [gasto(10, "2026-12-05", 501.5), gasto(11, "2026-12-04", 803)],
      usados
    );
    expect(r.get(0)).toBe(10);
    expect(r.has(1)).toBe(false);
    expect([...usados]).toEqual([10]);
  });

  it("una línea anterior en el PDF no le gana el gasto a la que coincide en el día exacto", () => {
    const r = cruzarExactos(
      [linea(0, "2026-12-05", 300), linea(1, "2026-12-04", 300)],
      [gasto(10, "2026-12-04", 300), gasto(11, "2026-12-05", 300)],
      new Set()
    );
    expect(r.get(0)).toBe(11);
    expect(r.get(1)).toBe(10);
  });

  it("con dos gastos del mismo importe prefiere el del mismo comercio", () => {
    const r = cruzarExactos(
      [linea(0, "2026-12-04", 167, 7)],
      [gasto(10, "2026-12-04", 167, 3), gasto(11, "2026-12-04", 167, 7)],
      new Set()
    );
    expect(r.get(0)).toBe(11);
  });

  it("no toma un gasto ya usado ni repite un gasto en dos líneas", () => {
    const r = cruzarExactos(
      [linea(0, "2026-12-04", 167), linea(1, "2026-12-04", 167)],
      [gasto(10, "2026-12-04", 167), gasto(11, "2026-12-04", 167)],
      new Set([10])
    );
    expect(r.get(0)).toBe(11);
    expect(r.has(1)).toBe(false);
  });

  it("no le deja sin gasto a una línea que sólo podía ser uno que otra tomó primero", () => {
    const usados = new Set<number>();
    const r = cruzarExactos(
      [linea(0, "2026-12-04", 100), linea(1, "2026-12-04", 101.5)],
      [gasto(10, "2026-12-04", 100), gasto(11, "2026-12-04", 98)],
      usados
    );
    expect(r.get(0)).toBe(11);
    expect(r.get(1)).toBe(10);
    expect([...usados].sort()).toEqual([10, 11]);
  });

  it("lo cruzado en una pasada más segura no se reparte de nuevo en las siguientes", () => {
    const r = cruzarExactos(
      [linea(0, "2026-12-04", 100), linea(1, "2026-12-04", 100, 7)],
      [gasto(10, "2026-12-04", 100, 7)],
      new Set()
    );
    expect(r.get(1)).toBe(10);
    expect(r.has(0)).toBe(false);
  });

  it("una cuota no cruza con un gasto marcado con otro número de cuota", () => {
    const r = cruzarExactos(
      [linea(0, "2026-12-10", 6603.77, null, "LOI CUOTA 04/04")],
      [gasto(10, "2026-12-10", 6603.77, 1, ["LOI", "LOI CUOTA 03/04"])],
      new Set()
    );
    expect(r.has(0)).toBe(false);
  });
});

describe("gastoParecido", () => {
  it("propone el gasto del mismo comercio con unos pesos de diferencia", () => {
    const r = gastoParecido(
      linea(0, "2026-12-04", 1990, 5),
      [gasto(10, "2026-12-04", 1949.71, 5)],
      new Set()
    );
    expect(r?.id).toBe(10);
  });

  it("propone una propina (10%) del mismo día aunque todavía no se sepa el comercio", () => {
    const r = gastoParecido(
      linea(0, "2026-12-04", 1100),
      [gasto(10, "2026-12-04", 1000)],
      new Set()
    );
    expect(r?.id).toBe(10);
  });

  it("no propone una compra de otro día con un 9% de diferencia y comercio desconocido", () => {
    const r = gastoParecido(
      linea(0, "2026-12-08", 1408),
      [gasto(10, "2026-12-07", 1280)],
      new Set()
    );
    expect(r).toBeNull();
  });

  it("no propone el gasto de otro comercio conocido salvo por una diferencia de cotización", () => {
    const candidatos = [gasto(10, "2026-12-04", 1000, 3)];
    expect(gastoParecido(linea(0, "2026-12-04", 1080, 5), candidatos, new Set())).toBeNull();
    expect(gastoParecido(linea(0, "2026-12-04", 1020, 5), candidatos, new Set())?.id).toBe(10);
  });

  it("prefiere el mismo comercio aunque otro gasto esté más cerca en importe", () => {
    const r = gastoParecido(
      linea(0, "2026-12-04", 1000, 5),
      [gasto(10, "2026-12-04", 1005, 3), gasto(11, "2026-12-05", 1100, 5)],
      new Set()
    );
    expect(r?.id).toBe(11);
  });

  it("no propone un gasto ya tomado por otra línea", () => {
    const r = gastoParecido(
      linea(0, "2026-12-04", 1990, 5),
      [gasto(10, "2026-12-04", 1949.71, 5)],
      new Set([10])
    );
    expect(r).toBeNull();
  });
});
