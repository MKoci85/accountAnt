"use server";

import { accion } from "@/lib/acciones-server";
import { revalidatePath } from "next/cache";
import {
  configDe,
  esProveedorValido,
  PROVEEDORES,
  type ProveedorIA,
} from "@/lib/proveedores-ia";
import {
  AJUSTES,
  MAX_CANTIDAD_RESPALDOS,
  borrarConfig,
  cantidadRespaldosPorDefecto,
  leerCantidadRespaldos,
  claveApiKey,
  claveModelo,
  escribirAjuste,
  escribirCatalogoModelos,
  escribirConfig,
  escribirLimitadorActivo,
  escribirAjusteBandeja,
  esAjusteBandeja,
  leerAjustesBandeja,
  type AjustesBandeja,
  escribirModelosRespaldo,
  escribirProveedorIA,
  escribirRpdEfectivo,
  escribirTpmEfectivo,
  escribirUrlIA,
  esAjuste,
  leerAjuste,
  leerApiKeyIA,
  leerCatalogoModelos,
  leerLimitadorActivo,
  leerModeloIA,
  leerModelosRespaldo,
  leerProveedorIA,
  leerRpdEfectivo,
  leerTpmEfectivo,
  leerUrlIA,
  validarUrl,
  type Ajuste,
  type ValorAjuste,
} from "@/lib/config-server";
import { escribirAjustesRespaldo } from "@/lib/respaldo-server";
import type { AjustesRespaldo } from "@/lib/respaldo.mjs";
import { revalidarBandeja } from "@/lib/revalidacion";

function enmascarar(key: string): string {
  const puntos = "•".repeat(Math.max(8, Math.min(key.length - 4, 24)));
  return `${puntos}${key.slice(-4)}`;
}

export type EstadoProveedorIA = {
  proveedor: ProveedorIA;
  guardada: boolean;
  enmascarada: string | null;
  modelo: string;
  modeloPorDefecto: string;
  url: string;
  urlPorDefecto: string;
  tpm: number | null;
  tpmPorDefecto: number | null;
  rpd: number | null;
  rpdPorDefecto: number | null;
  rpmPorDefecto: number | null;
  respaldos: string[];
  respaldosPorDefecto: string[];
  cantidadRespaldos: number;
  cantidadRespaldosPorDefecto: number;
  maxCantidadRespaldos: number;
  catalogo: {
    modelos: string[];
    actualizadoEn: string;
    urlListado: string;
  } | null;
};

async function estadoDe(proveedor: ProveedorIA): Promise<EstadoProveedorIA> {
  const config = configDe(proveedor);
  const key = await leerApiKeyIA(proveedor);
  const modelo = await leerModeloIA(proveedor);
  return {
    proveedor,
    guardada: key !== null,
    enmascarada: key ? enmascarar(key) : null,
    modelo,
    modeloPorDefecto: config.modelo,
    url: (await leerUrlIA(proveedor)) ?? "",
    urlPorDefecto: config.baseUrl ?? "",
    tpm: await leerTpmEfectivo(proveedor, modelo),
    tpmPorDefecto: config.tpmGratuito ?? null,
    rpd: await leerRpdEfectivo(proveedor),
    rpdPorDefecto: config.rpdGratuito ?? null,
    rpmPorDefecto: config.rpmGratuito ?? null,
    respaldos: await leerModelosRespaldo(proveedor),
    respaldosPorDefecto: config.modelosRespaldo ?? [],
    cantidadRespaldos: await leerCantidadRespaldos(proveedor),
    cantidadRespaldosPorDefecto: cantidadRespaldosPorDefecto(proveedor),
    maxCantidadRespaldos: MAX_CANTIDAD_RESPALDOS,
    catalogo: config.catalogo
      ? {
          ...((await leerCatalogoModelos(proveedor)) ?? {
            modelos: [],
            actualizadoEn: "",
          }),
          urlListado: config.catalogo.urlListado,
        }
      : null,
  };
}

/** @returns El proveedor activo y la ficha de cada proveedor, para /ajustes. */
export async function obtenerEstadoIA(): Promise<{
  activo: ProveedorIA;
  estados: EstadoProveedorIA[];
}> {
  return {
    activo: await leerProveedorIA(),
    estados: await Promise.all(PROVEEDORES.map(({ id }) => estadoDe(id))),
  };
}

export type OpcionIA = {
  proveedor: ProveedorIA;
  nombre: string;
  modelo: string;
  modelosSugeridos: string[];
};

/**
 * @property activo el proveedor de las lecturas y el propuesto en el chat.
 * @property lecturas si el activo tiene API key: sin eso no se leen tickets ni estados de cuenta.
 * @property opciones los proveedores con API key, el activo primero.
 */
export type IADisponible = {
  activo: ProveedorIA;
  lecturas: boolean;
  opciones: OpcionIA[];
};

/**
 * @returns Los proveedores con API key y sus modelos sugeridos, o null si ninguno tiene.
 */
export async function obtenerIADisponible(): Promise<IADisponible | null> {
  const activo = await leerProveedorIA();
  const opciones: OpcionIA[] = [];
  for (const { id, nombre, modelosRecomendados } of PROVEEDORES) {
    if (!(await leerApiKeyIA(id))) continue;
    const modelo = await leerModeloIA(id);
    const catalogo = (await leerCatalogoModelos(id))?.modelos ?? [];
    opciones.push({
      proveedor: id,
      nombre,
      modelo,
      modelosSugeridos: [
        ...new Set([modelo, ...(modelosRecomendados ?? []), ...catalogo]),
      ],
    });
  }
  if (opciones.length === 0) return null;
  opciones.sort((a, b) => Number(b.proveedor === activo) - Number(a.proveedor === activo));
  return {
    activo,
    lecturas: opciones[0].proveedor === activo,
    opciones,
  };
}

export async function obtenerAjustesBandeja(): Promise<AjustesBandeja> {
  return leerAjustesBandeja();
}

export const guardarAjusteBandeja = accion(async (
  ajuste: keyof AjustesBandeja,
  activo: boolean,
) => {
  if (!esAjusteBandeja(ajuste)) {
    throw new Error("Ajuste de bandeja desconocido");
  }
  await escribirAjusteBandeja(ajuste, activo);
  revalidarBandeja();
});

export const guardarAjustesRespaldo = accion(async (
  cambio: Partial<AjustesRespaldo>,
) => {
  await escribirAjustesRespaldo(cambio);
  revalidatePath("/ajustes");
  revalidatePath("/");
});

export async function obtenerLimitadorIA(): Promise<boolean> {
  return leerLimitadorActivo();
}

export const guardarLimitadorIA = accion(async (activo: boolean) => {
  await escribirLimitadorActivo(activo);
  revalidatePath("/ajustes");
  revalidatePath("/estado-cuenta");
});

export const guardarApiKeyIA = accion(async (proveedor: ProveedorIA, apiKey: string) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  const key = apiKey.trim();
  if (!key) throw new Error("La API key no puede estar vacía");

  await escribirConfig(claveApiKey(proveedor), key);

  revalidatePath("/ajustes");
  revalidatePath("/estado-cuenta");
});

export const borrarApiKeyIA = accion(async (proveedor: ProveedorIA) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  await borrarConfig(claveApiKey(proveedor));
  revalidatePath("/ajustes");
  revalidatePath("/estado-cuenta");
});

export const guardarProveedorActivoIA = accion(async (proveedor: ProveedorIA) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  await escribirProveedorIA(proveedor);
  revalidatePath("/ajustes");
  revalidatePath("/estado-cuenta");
  revalidatePath("/gastos/nuevo");
  revalidatePath("/reportes");
  revalidatePath("/reportes/asistente");
});

export const guardarModeloIA = accion(async (proveedor: ProveedorIA, modelo: string) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  const valor = modelo.trim();
  if (valor) await escribirConfig(claveModelo(proveedor), valor);
  else await borrarConfig(claveModelo(proveedor));

  revalidatePath("/ajustes");
});

/**
 * Guarda los modelos a los que saltan las lecturas de fotos y PDF cuando el
 * principal está saturado o ya no existe.
 * @param proveedor Proveedor al que pertenece la lista.
 * @param modelos Ids separados por coma; vacío vuelve al default del código.
 */
export const guardarModelosRespaldoIA = accion(async (
  proveedor: ProveedorIA,
  modelos: string,
) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  await escribirModelosRespaldo(proveedor, modelos);
  revalidatePath("/ajustes");
});

export const guardarTpmIA = accion(async (
  proveedor: ProveedorIA,
  modelo: string,
  tpm: number | null,
) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  if (tpm !== null && (!Number.isFinite(tpm) || tpm <= 0)) {
    throw new Error("El TPM tiene que ser un número mayor que cero");
  }
  await escribirTpmEfectivo(proveedor, modelo.trim() || (await leerModeloIA(proveedor)), tpm);
  revalidatePath("/ajustes");
  revalidatePath("/estado-cuenta");
  revalidatePath("/reportes/asistente");
});

export const guardarRpdIA = accion(async (proveedor: ProveedorIA, rpd: number | null) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  if (rpd !== null && (!Number.isFinite(rpd) || rpd <= 0)) {
    throw new Error("El límite diario tiene que ser un número mayor que cero");
  }
  await escribirRpdEfectivo(proveedor, rpd);
  revalidatePath("/ajustes");
  revalidatePath("/estado-cuenta");
  revalidatePath("/reportes/asistente");
});

export type ConfigAvanzada = {
  [K in Ajuste]: { valor: ValorAjuste<K>; porDefecto: ValorAjuste<K> };
};

export async function obtenerConfigAvanzada(): Promise<ConfigAvanzada> {
  const entradas = await Promise.all(
    (Object.keys(AJUSTES) as Ajuste[]).map(async (ajuste) => [
      ajuste,
      { valor: await leerAjuste(ajuste), porDefecto: AJUSTES[ajuste].porDefecto },
    ]),
  );
  return Object.fromEntries(entradas) as ConfigAvanzada;
}

/**
 * Guarda un ajuste de `AJUSTES`, validando el valor según el tipo de su
 * default: un número tiene que ser positivo y un texto (todos son URL) tiene
 * que ser una URL `http:`/`https:`.
 */
export const guardarAjuste = accion(async (ajuste: Ajuste, valor: number | string) => {
  if (!esAjuste(ajuste)) throw new Error("Ajuste desconocido");
  const { porDefecto, nombre, revalidar } = AJUSTES[ajuste];

  if (typeof porDefecto === "number") {
    if (typeof valor !== "number" || !Number.isFinite(valor) || valor <= 0) {
      throw new Error(`${nombre} tiene que ser un número mayor que cero`);
    }
    await escribirAjuste(ajuste, valor);
  } else {
    const limpio = typeof valor === "string" ? valor.trim() : "";
    if (!limpio) throw new Error(`${nombre} no puede estar vacío`);
    validarUrl(limpio, nombre);
    await escribirAjuste(ajuste, limpio);
  }

  revalidatePath("/ajustes");
  for (const ruta of revalidar) revalidatePath(ruta);
});

export const guardarUrlProveedorIA = accion(async (
  proveedor: ProveedorIA,
  url: string,
) => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  await escribirUrlIA(proveedor, url);
  revalidatePath("/ajustes");
  revalidatePath("/estado-cuenta");
});

/**
 * Refresca el catálogo de modelos sugeridos de un proveedor desde su endpoint
 * de `/models`. No consume cuota del limitador.
 * @param proveedor Proveedor cuyo catálogo actualizar.
 * @returns Si se pudo actualizar, un mensaje descriptivo y los modelos encontrados.
 */
export const actualizarModelosProveedor = accion(async (
  proveedor: ProveedorIA,
): Promise<{ ok: boolean; mensaje: string; modelos: string[] }> => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  const config = configDe(proveedor);
  const { catalogo } = config;
  if (!catalogo) {
    return {
      ok: false,
      mensaje: `${config.nombre} no publica un catálogo de modelos actualizable.`,
      modelos: [],
    };
  }

  const apiKey = await leerApiKeyIA(proveedor);
  if (!apiKey) {
    return {
      ok: false,
      mensaje: `${config.nombre} pide la API key para listar sus modelos: guardala primero.`,
      modelos: [],
    };
  }

  let encontrados: string[] | null;
  try {
    const r = await fetch(catalogo.url, {
      headers: {
        accept: "application/json",
        ...catalogo.encabezados(apiKey),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(await leerAjuste("iaTimeoutMs")),
    });
    if (!r.ok) {
      return {
        ok: false,
        mensaje: `${config.nombre} respondió ${r.status} al pedir el catálogo. El modelo se puede escribir a mano igual.`,
        modelos: [],
      };
    }
    encontrados = catalogo.modelos(await r.json());
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    return {
      ok: false,
      mensaje: timeout
        ? `${config.nombre} tardó demasiado en responder el catálogo.`
        : `No se pudo consultar el catálogo de ${config.nombre}. El modelo se puede escribir a mano igual.`,
      modelos: [],
    };
  }

  if (!encontrados) {
    return {
      ok: false,
      mensaje: `El catálogo de ${config.nombre} vino con un formato inesperado. El modelo se puede escribir a mano igual.`,
      modelos: [],
    };
  }

  const modelos = [...encontrados].sort();
  if (modelos.length === 0) {
    return {
      ok: false,
      mensaje: `${config.nombre} no está listando modelos disponibles ahora mismo. Se dejan las sugerencias anteriores.`,
      modelos: [],
    };
  }

  await escribirCatalogoModelos(proveedor, modelos);
  revalidatePath("/ajustes");

  const plural =
    modelos.length === 1 ? "modelo disponible" : "modelos disponibles";
  return {
    ok: true,
    mensaje: `${modelos.length} ${plural} de ${config.nombre}.`,
    modelos,
  };
});
