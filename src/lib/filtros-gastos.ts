import { aISO, esFechaISOValida, mesEnCurso } from "@/lib/formato";
import { sumarDias } from "@/lib/fechas";

/**
 * `personalizado` existe para recibir los links de /reportes con fechas
 * exactas: los otros rangos son ventanas relativas a hoy, y caer en el más
 * parecido mentiría sobre qué período se está viendo.
 */
export const RANGOS_FECHA = ["todas", "7d", "30d", "mes", "personalizado"] as const;
export type RangoFechaKey = (typeof RANGOS_FECHA)[number];

export type CampoFechaKey = "gasto" | "carga";

export const OPCIONES_POR_PAGINA = [10, 25, 50, 100] as const;

export type FiltrosGastos = {
  busqueda: string;
  /** Id como texto, o `"todas"`. */
  categoriaId: string;
  /** Id como texto, o `"todos"`. */
  emisorId: string;
  rangoFecha: RangoFechaKey;
  campoFecha: CampoFechaKey;
  periodo: { desde: string; hasta: string };
  /**
   * Un ítem exacto del catálogo, sólo para los links de /reportes: buscar su
   * nombre como texto trae también los otros ítems que lo contienen. No tiene
   * menú (serían cientos de opciones); se ve como etiqueta y se quita.
   */
  item: { id: number; nombre: string } | null;
};

/**
 * Lo que pide /gastos, tal como viaja en la URL. `soloSinRevisar` ignora los
 * demás filtros a propósito: es una lista de pendientes, no un período.
 */
export type ConsultaGastos = {
  filtros: FiltrosGastos;
  soloSinRevisar: boolean;
  pagina: number;
  porPagina: number;
};

function enteroPositivo(valor: string | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function idOTodos(valor: string | null, todos: string): string {
  return enteroPositivo(valor) === null ? todos : String(Number(valor));
}

function fechaOVacia(valor: string | null): string {
  return valor && esFechaISOValida(valor) ? valor : "";
}

/** Lee la consulta de la URL; cualquier valor que no se entienda cae en su default. */
export function consultaDesdeURL(params: URLSearchParams): ConsultaGastos {
  const leidas = [fechaOVacia(params.get("desde")), fechaOVacia(params.get("hasta"))];
  const [desde, hasta] = leidas[0] && leidas[1] && leidas[0] > leidas[1] ? leidas.reverse() : leidas;
  const rango = params.get("rango");
  const itemId = enteroPositivo(params.get("item"));
  const porPagina = enteroPositivo(params.get("n"));
  return {
    filtros: {
      item: itemId ? { id: itemId, nombre: params.get("itemNombre") ?? `Ítem ${itemId}` } : null,
      busqueda: params.get("q") ?? "",
      categoriaId: idOTodos(params.get("categoria"), "todas"),
      emisorId: idOTodos(params.get("emisor"), "todos"),
      rangoFecha: RANGOS_FECHA.includes(rango as RangoFechaKey)
        ? (rango as RangoFechaKey)
        : desde || hasta
          ? "personalizado"
          : "todas",
      campoFecha: params.get("campo") === "carga" ? "carga" : "gasto",
      periodo: { desde, hasta },
    },
    soloSinRevisar: params.get("automaticos") !== null,
    pagina: enteroPositivo(params.get("p")) ?? 1,
    porPagina: OPCIONES_POR_PAGINA.includes(porPagina as 10)
      ? (porPagina as number)
      : OPCIONES_POR_PAGINA[0],
  };
}

/** La inversa de `consultaDesdeURL`: sólo escribe lo que no es default. */
export function consultaAURL(c: ConsultaGastos): URLSearchParams {
  const { filtros: f } = c;
  const params = new URLSearchParams();
  if (c.soloSinRevisar) params.set("automaticos", "1");
  if (f.busqueda) params.set("q", f.busqueda);
  if (f.categoriaId !== "todas") params.set("categoria", f.categoriaId);
  if (f.emisorId !== "todos") params.set("emisor", f.emisorId);
  if (f.item) {
    params.set("item", String(f.item.id));
    params.set("itemNombre", f.item.nombre);
  }
  if (f.rangoFecha !== "todas") params.set("rango", f.rangoFecha);
  if (f.rangoFecha === "personalizado") {
    if (f.periodo.desde) params.set("desde", f.periodo.desde);
    if (f.periodo.hasta) params.set("hasta", f.periodo.hasta);
  }
  if (f.campoFecha === "carga") params.set("campo", "carga");
  if (c.porPagina !== OPCIONES_POR_PAGINA[0]) params.set("n", String(c.porPagina));
  if (c.pagina > 1) params.set("p", String(c.pagina));
  return params;
}

/**
 * El rango de fechas elegido como límites ISO inclusivos, resueltos contra
 * `hoy` (día local). `null` = sin filtro de fecha; un límite `null` = abierto.
 */
export function limitesDeRango(
  filtros: Pick<FiltrosGastos, "rangoFecha" | "periodo">,
  hoy: Date
): { desde: string | null; hasta: string | null } | null {
  switch (filtros.rangoFecha) {
    case "todas":
      return null;
    case "personalizado":
      return {
        desde: filtros.periodo.desde || null,
        hasta: filtros.periodo.hasta || null,
      };
    case "mes": {
      const { desde } = mesEnCurso(hoy);
      return { desde, hasta: `${desde.slice(0, 7)}-31` };
    }
    case "7d":
      return { desde: sumarDias(aISO(hoy), -6), hasta: aISO(hoy) };
    case "30d":
      return { desde: sumarDias(aISO(hoy), -29), hasta: aISO(hoy) };
  }
}
