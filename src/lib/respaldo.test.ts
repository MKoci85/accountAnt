import { describe, expect, it } from "vitest";
import { sumarDias } from "@/lib/fechas";
import {
  ajustesDeRespaldo,
  correspondeRespaldo,
  esClaveSecreta,
  RESPALDO_POR_DEFECTO,
  respaldosABorrar,
} from "@/lib/respaldo.mjs";

const HOY = "2026-06-20";
const ultimosDias = (cantidad: number) =>
  Array.from({ length: cantidad }, (_, i) => sumarDias(HOY, -i));

describe("respaldosABorrar", () => {
  it("conserva los 14 más recientes y el primero de cada mes", () => {
    const borrar = respaldosABorrar(ultimosDias(40), HOY);
    const quedan = ultimosDias(40).filter((d) => !borrar.includes(d));
    expect(quedan).toEqual([...ultimosDias(14), "2026-06-01", "2026-05-12"]);
  });

  it("con pocos backups no borra ninguno, aunque sean viejos", () => {
    expect(respaldosABorrar(["2024-01-05", "2024-01-06", HOY], HOY)).toEqual([]);
  });

  it("borra los mensuales de hace 12 meses o más", () => {
    const viejos = ["2025-06-01", "2025-07-01"];
    expect(respaldosABorrar([...viejos, ...ultimosDias(14)], HOY)).toEqual(["2025-06-01"]);
  });

  it("nunca toca lo que no es un backup ni una fecha futura", () => {
    const ajenos = ["Fotos", "2020-13-45", "2020-02-30", "2020-01-01 copia", ".respaldo-x", "2027-01-01"];
    expect(respaldosABorrar([...ajenos, ...ultimosDias(14)], HOY)).toEqual([]);
  });
});

describe("correspondeRespaldo", () => {
  const ajustes = { carpeta: "X:\\copias", cadaDias: 3, incluirClaves: false };
  const hecho = (dia: string) => ({
    ultimoCorrecto: `${dia}T23:50:00`,
    destino: ajustes.carpeta,
    conClaves: false,
  });

  it("espera los días elegidos, contados por fecha y no por hora", () => {
    expect(correspondeRespaldo(hecho("2026-06-18"), ajustes, HOY)).toBe(false);
    expect(correspondeRespaldo(hecho("2026-06-17"), ajustes, HOY)).toBe(true);
  });

  it("no se queda sin hacer backups si no hay registro o quedó con fecha futura", () => {
    expect(correspondeRespaldo({}, ajustes, HOY)).toBe(true);
    expect(correspondeRespaldo(hecho("2027-01-01"), ajustes, HOY)).toBe(true);
  });

  it("rehace el de hoy si cambió la carpeta o la decisión sobre las claves", () => {
    expect(correspondeRespaldo(hecho(HOY), { ...ajustes, carpeta: "Y:\\otra" }, HOY)).toBe(true);
    expect(correspondeRespaldo(hecho(HOY), { ...ajustes, incluirClaves: true }, HOY)).toBe(true);
  });
});

describe("ajustesDeRespaldo", () => {
  it("sin nada guardado, o con valores inválidos, no incluye las claves", () => {
    expect(ajustesDeRespaldo({})).toEqual(RESPALDO_POR_DEFECTO);
    expect(
      ajustesDeRespaldo({
        respaldo_carpeta: " ",
        respaldo_cada_dias: "0",
        respaldo_incluir_claves: "true",
      })
    ).toEqual(RESPALDO_POR_DEFECTO);
  });
});

describe("esClaveSecreta", () => {
  it("reconoce las claves que no van en el backup salvo que se elija", () => {
    for (const clave of [
      "ia_api_key_gemini",
      "ia_api_key_openai",
      "whatsapp_token",
      "whatsapp_app_secret",
      "whatsapp_verify_token",
    ]) {
      expect(esClaveSecreta(clave), clave).toBe(true);
    }
  });

  it("deja el resto de los ajustes en el backup", () => {
    for (const clave of ["ia_modelo_gemini", "whatsapp_activo", "cuotas_umbral_pregunta"]) {
      expect(esClaveSecreta(clave), clave).toBe(false);
    }
  });
});
