"use server";

import { accion } from "@/lib/acciones-server";
import { revalidatePath } from "next/cache";
import {
  configDe,
  esProveedorValido,
  PROVEEDOR_IA,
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
  leerRpdEfectivo,
  leerTpmEfectivo,
  leerUrlIA,
  validarUrl,
  type Ajuste,
  type ValorAjuste,
} from "@/lib/config-server";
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

export async function obtenerEstadoIA(): Promise<EstadoProveedorIA> {
  const proveedor = PROVEEDOR_IA;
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

export type IADisponible = {
  modelo: string;
  modelosSugeridos: string[];
};

/**
 * @returns El modelo configurado y los sugeridos, o null si no hay API key.
 */
export async function obtenerIADisponible(): Promise<IADisponible | null> {
  if (!(await leerApiKeyIA(PROVEEDOR_IA))) return null;
  const modelo = await leerModeloIA(PROVEEDOR_IA);
  const catalogo = (await leerCatalogoModelos(PROVEEDOR_IA))?.modelos ?? [];
  return { modelo, modelosSugeridos: [...new Set([modelo, ...catalogo])] };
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
        [catalogo.headerApiKey]: apiKey,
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
