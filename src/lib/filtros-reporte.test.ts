import { describe, expect, it } from "vitest";
import {
  consultaReporteAURL,
  consultaReporteDesdeURL,
  filtrosDeConsulta,
  resolverRango,
  type ConsultaReporte,
} from "@/lib/filtros-reporte";

const HOY = "2026-06-20";
const categorias = [{ id: 1 }, { id: 2 }, { id: 3 }];
const emisores = [{ id: 10 }, { id: 20 }];
const leer = (url: string) =>
  consultaReporteDesdeURL(new URLSearchParams(url), categorias, emisores);

const POR_DEFECTO: ConsultaReporte = {
  rango: "mes",
  periodo: { desde: "", hasta: "" },
  categoriaIds: [],
  emisorIds: [],
};

describe("consulta de /reportes en la URL", () => {
  it("vuelve igual después de escribirla y leerla", () => {
    const consultas: ConsultaReporte[] = [
      POR_DEFECTO,
      { ...POR_DEFECTO, rango: "mesAnterior", categoriaIds: [1, 3], emisorIds: [20] },
      {
        ...POR_DEFECTO,
        rango: "personalizado",
        periodo: { desde: "2026-01-05", hasta: "2026-02-10" },
      },
      { ...POR_DEFECTO, rango: "personalizado", periodo: { desde: "2026-01-05", hasta: "" } },
    ];
    for (const c of consultas) expect(leer(consultaReporteAURL(c).toString())).toEqual(c);
  });

  it("lo que no se entiende cae en el default", () => {
    expect(leer("rango=otro&desde=2026-02-31&hasta=x&categorias=a,,-1&comercios=1.5")).toEqual(
      POR_DEFECTO
    );
  });

  it("ignora categorías y comercios que ya no existen", () => {
    const c = leer("categorias=2,99&comercios=77");
    expect(c.categoriaIds).toEqual([2]);
    expect(c.emisorIds).toEqual([]);
  });

  it("ordena las fechas al revés y completa las abiertas", () => {
    const alReves = filtrosDeConsulta(leer("desde=2026-03-10&hasta=2026-03-01"), HOY);
    expect([alReves.desde, alReves.hasta]).toEqual(["2026-03-01", "2026-03-10"]);
    const abierta = filtrosDeConsulta(leer("rango=personalizado"), HOY);
    expect([abierta.desde, abierta.hasta]).toEqual(["1900-01-01", HOY]);
  });
});

describe("resolverRango", () => {
  it("cruza el cambio de año y termina en el último día del mes", () => {
    expect(resolverRango("mesAnterior", "2026-03-31")).toEqual({
      desde: "2026-02-01",
      hasta: "2026-02-28",
    });
    expect(resolverRango("mesAnterior", "2026-01-15")).toEqual({
      desde: "2025-12-01",
      hasta: "2025-12-31",
    });
    expect(resolverRango("6m", "2026-02-28").desde).toBe("2025-09-01");
  });
});
