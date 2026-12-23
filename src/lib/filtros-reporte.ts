import type { FiltrosReporte } from "@/db/tipos";
import { sumarDias, sumarMeses } from "@/lib/fechas";
import { esFechaISOValida } from "@/lib/formato";

export const RANGOS_REPORTE = [
  { key: "mes", label: "Este mes" },
  { key: "mesAnterior", label: "Mes anterior" },
  { key: "3m", label: "Últimos 3 meses" },
  { key: "6m", label: "Últimos 6 meses" },
  { key: "anio", label: "Este año" },
  { key: "todo", label: "Todo" },
] as const;

export type RangoReporteKey = (typeof RANGOS_REPORTE)[number]["key"];

/**
 * Lo que pide /reportes, tal como viaja en la URL. Un rango con nombre se guarda
 * por su nombre y no por sus fechas, para que "Este mes" siga siendo el mes en
 * curso al volver a abrir el enlace.
 */
export type ConsultaReporte = {
  rango: RangoReporteKey | "personalizado";
  /** Sólo cuenta en `personalizado`; una fecha vacía es un límite abierto. */
  periodo: { desde: string; hasta: string };
  categoriaIds: number[];
  emisorIds: number[];
};

const PRINCIPIO = "1900-01-01";
const SIN_PERIODO = { desde: "", hasta: "" };

/** @param hoy `AAAA-MM-DD`. */
export function resolverRango(
  rango: RangoReporteKey,
  hoy: string
): { desde: string; hasta: string } {
  const inicioDeMes = `${hoy.slice(0, 7)}-01`;
  switch (rango) {
    case "mes":
      return { desde: inicioDeMes, hasta: hoy };
    case "mesAnterior":
      return { desde: sumarMeses(inicioDeMes, -1), hasta: sumarDias(inicioDeMes, -1) };
    case "3m":
      return { desde: sumarMeses(inicioDeMes, -2), hasta: hoy };
    case "6m":
      return { desde: sumarMeses(inicioDeMes, -5), hasta: hoy };
    case "anio":
      return { desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy };
    case "todo":
      return { desde: PRINCIPIO, hasta: hoy };
  }
}

/** Las fechas que se ven en los campos: las escritas a mano, o las del rango. */
export function periodoDeConsulta(c: ConsultaReporte, hoy: string) {
  return c.rango === "personalizado" ? c.periodo : resolverRango(c.rango, hoy);
}

/** La consulta con las fechas resueltas, como la espera `obtenerReporte`. */
export function filtrosDeConsulta(c: ConsultaReporte, hoy: string): FiltrosReporte {
  const { desde, hasta } = periodoDeConsulta(c, hoy);
  return {
    desde: desde || PRINCIPIO,
    hasta: hasta || hoy,
    categoriaIds: c.categoriaIds,
    emisorIds: c.emisorIds,
  };
}

function fechaOVacia(valor: string | null): string {
  return valor && esFechaISOValida(valor) ? valor : "";
}

function idsConocidos(valor: string | null, conocidos: { id: number }[]): number[] {
  const pedidos = new Set((valor ?? "").split(",").map(Number));
  return conocidos.filter((c) => pedidos.has(c.id)).map((c) => c.id);
}

/**
 * Lee la consulta de la URL; cualquier valor que no se entienda cae en su
 * default. Una categoría o un comercio que ya no existe se ignora: filtrar por
 * él dejaría el reporte vacío mientras el menú dice "Todas".
 */
export function consultaReporteDesdeURL(
  params: URLSearchParams,
  categorias: { id: number }[],
  emisores: { id: number }[]
): ConsultaReporte {
  const leidas = [fechaOVacia(params.get("desde")), fechaOVacia(params.get("hasta"))];
  const [desde, hasta] = leidas[0] && leidas[1] && leidas[0] > leidas[1] ? leidas.reverse() : leidas;
  const pedido = params.get("rango");
  const rango = RANGOS_REPORTE.find((r) => r.key === pedido)?.key;
  const personalizado = !rango && (pedido === "personalizado" || !!desde || !!hasta);
  return {
    rango: personalizado ? "personalizado" : (rango ?? "mes"),
    periodo: personalizado ? { desde, hasta } : SIN_PERIODO,
    categoriaIds: idsConocidos(params.get("categorias"), categorias),
    emisorIds: idsConocidos(params.get("comercios"), emisores),
  };
}

/** La inversa de `consultaReporteDesdeURL`: sólo escribe lo que no es default. */
export function consultaReporteAURL(c: ConsultaReporte): URLSearchParams {
  const params = new URLSearchParams();
  if (c.rango !== "mes") params.set("rango", c.rango);
  if (c.rango === "personalizado") {
    if (c.periodo.desde) params.set("desde", c.periodo.desde);
    if (c.periodo.hasta) params.set("hasta", c.periodo.hasta);
  }
  if (c.categoriaIds.length) params.set("categorias", c.categoriaIds.join(","));
  if (c.emisorIds.length) params.set("comercios", c.emisorIds.join(","));
  return params;
}
