"use server";

import { desenvolver } from "@/lib/resultado";
import { accion } from "@/lib/acciones-server";
import { revalidatePath } from "next/cache";
import {
  MAX_CANTIDAD_RESPALDOS,
  escribirCantidadRespaldos,
  leerAjuste,
  leerApiKeyIA,
  leerCatalogoModelos,
  leerModeloIA,
  leerCantidadRespaldos,
  leerProveedorIA,
  leerRespaldosSinRecortar,
} from "@/lib/config-server";
import {
  actualizarModelosProveedor,
  guardarModeloIA,
  guardarModelosRespaldoIA,
} from "@/app/actions/configuracion";
import {
  llamar,
  type ImagenAdjunta,
  type RespuestaIA,
} from "@/lib/ia-cliente";
import { registrarUso } from "@/lib/limitador-ia";
import {
  candidatosDeRespaldo,
  esProveedorValido,
  type ProveedorIA,
} from "@/lib/proveedores-ia";

import * as lecturas from "@/lib/ia-server";
import type { FuenteIA } from "@/lib/ia-server";

export type { ImagenAdjunta };

/**
 * Prueba la conexión con un proveedor de IA con un prompt trivial.
 * @param override Proveedor/API key a probar en vez de los guardados.
 * @returns Si la conexión funcionó, con un mensaje descriptivo.
 */
export async function probarConexionIA(override?: {
  proveedor: ProveedorIA;
  apiKey?: string;
}): Promise<{ ok: boolean; mensaje: string }> {
  if (override && !esProveedorValido(override.proveedor)) {
    return { ok: false, mensaje: "Proveedor de IA desconocido" };
  }
  const proveedor = override?.proveedor ?? (await leerProveedorIA());
  const apiKey = override?.apiKey?.trim() || (await leerApiKeyIA(proveedor));
  if (!apiKey) return { ok: false, mensaje: "No hay API key configurada" };

  const modelo = await leerModeloIA(proveedor);

  const r = await consultaMinima(proveedor, apiKey, modelo);
  return r.ok
    ? { ok: true, mensaje: `Conexión correcta con ${modelo}` }
    : { ok: false, mensaje: r.error };
}

const TOKENS_CONSULTA_MINIMA = 256;
const MAX_CANDIDATOS_FALLIDOS = 3;

async function consultaMinima(
  proveedor: ProveedorIA,
  apiKey: string,
  modelo: string,
  timeoutMs?: number,
): Promise<RespuestaIA> {
  await registrarUso(proveedor, modelo, TOKENS_CONSULTA_MINIMA, "test");
  return llamar(
    proveedor,
    apiKey,
    modelo,
    {
      mensajes: [{ rol: "user", contenido: "Respondé solamente: OK" }],
      timeoutMs,
    },
    TOKENS_CONSULTA_MINIMA,
  );
}

type ResultadoRespaldos = { respaldos: string[]; aviso: string | null };

/**
 * Lleva la lista de respaldos de un proveedor a la cantidad elegida. Si sobran
 * no toca nada (la lectura ya recorta); si faltan, prueba candidatos con una
 * consulta mínima y sólo agrega los que responden: primero el preferido, después
 * el catálogo recién actualizado.
 * @param proveedor Proveedor cuya lista completar.
 * @param preferido Modelo a probar antes que el catálogo, y la posición que ocuparía.
 * @returns Los respaldos que quedaron y, si hubo que probar modelos, qué pasó.
 */
async function completarRespaldos(
  proveedor: ProveedorIA,
  preferido?: { modelo: string; lugar: number },
): Promise<ResultadoRespaldos> {
  const cantidad = await leerCantidadRespaldos(proveedor);
  const lista = await leerRespaldosSinRecortar(proveedor);
  if (lista.length >= cantidad) {
    return { respaldos: lista.slice(0, cantidad), aviso: null };
  }

  const faltan = (n: number) =>
    `Quedan ${n} de ${cantidad} modelos de respaldo.`;
  const apiKey = await leerApiKeyIA(proveedor);
  if (!apiKey) {
    return {
      respaldos: lista,
      aviso: `${faltan(lista.length)} Sin API key no se puede probar ninguno más.`,
    };
  }

  const principal = await leerModeloIA(proveedor);
  const timeoutMs = await leerAjuste("iaTimeoutChatMs");
  const agregados: string[] = [];
  const descartados: string[] = [];

  if (
    preferido &&
    preferido.modelo !== principal &&
    !lista.includes(preferido.modelo)
  ) {
    const r = await consultaMinima(
      proveedor,
      apiKey,
      preferido.modelo,
      timeoutMs,
    );
    if (r.ok || (r.status !== undefined && r.status >= 500)) {
      lista.splice(Math.min(preferido.lugar, lista.length), 0, preferido.modelo);
      agregados.push(preferido.modelo);
    } else {
      descartados.push(preferido.modelo);
    }
  }

  if (lista.length < cantidad) {
    const catalogo = desenvolver(await actualizarModelosProveedor(proveedor));
    const modelos = catalogo.ok
      ? catalogo.modelos
      : ((await leerCatalogoModelos(proveedor))?.modelos ?? []);
    const candidatos = candidatosDeRespaldo(modelos, principal, [
      principal,
      ...lista,
      ...descartados,
    ]);

    let fallidos = 0;
    for (const candidato of candidatos) {
      if (lista.length >= cantidad || fallidos >= MAX_CANDIDATOS_FALLIDOS) break;
      const r = await consultaMinima(proveedor, apiKey, candidato, timeoutMs);
      if (r.ok) {
        lista.push(candidato);
        agregados.push(candidato);
      } else {
        descartados.push(candidato);
        fallidos++;
      }
    }
  }

  if (agregados.length > 0) {
    desenvolver(await guardarModelosRespaldoIA(proveedor, lista.join(", ")));
  }

  const partes = [
    agregados.length > 0 &&
      `Se sumó como respaldo, tras una consulta de prueba: ${agregados.join(", ")}.`,
    descartados.length > 0 &&
      `No sirvieron como respaldo: ${descartados.join(", ")}.`,
    lista.length < cantidad && faltan(lista.length),
  ].filter(Boolean);
  return { respaldos: lista, aviso: partes.join(" ") || null };
}

/**
 * Cambia el modelo principal de un proveedor y, si con eso la lista de
 * respaldos queda corta (el nuevo principal era uno de ellos), la completa
 * probando primero el modelo anterior.
 * @param proveedor Proveedor al que pertenece el modelo.
 * @param modelo Modelo nuevo; vacío vuelve al default del código.
 * @returns Los respaldos que quedaron y, si la lista cambió, qué pasó con ella.
 */
export const cambiarModeloIA = accion(async (
  proveedor: ProveedorIA,
  modelo: string,
): Promise<ResultadoRespaldos> => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  const anterior = await leerModeloIA(proveedor);
  const antes = await leerRespaldosSinRecortar(proveedor);
  desenvolver(await guardarModeloIA(proveedor, modelo));
  const principal = await leerModeloIA(proveedor);

  const lugar = antes.indexOf(principal);
  return completarRespaldos(proveedor, {
    modelo: anterior,
    lugar: lugar === -1 ? antes.length : lugar,
  });
});

/**
 * Guarda cuántos modelos de respaldo quiere el usuario para un proveedor y
 * completa la lista si quedó corta.
 * @param proveedor Proveedor al que aplica.
 * @param cantidad Cantidad de respaldos; `null` vuelve al default del código.
 * @returns Los respaldos que quedaron y, si hubo que probar modelos, qué pasó.
 */
export const guardarCantidadRespaldosIA = accion(async (
  proveedor: ProveedorIA,
  cantidad: number | null,
): Promise<ResultadoRespaldos> => {
  if (!esProveedorValido(proveedor)) {
    throw new Error("Proveedor de IA desconocido");
  }
  if (
    cantidad !== null &&
    (!Number.isInteger(cantidad) ||
      cantidad < 0 ||
      cantidad > MAX_CANTIDAD_RESPALDOS)
  ) {
    throw new Error(
      `La cantidad de respaldos tiene que ser un número entre 0 y ${MAX_CANTIDAD_RESPALDOS}`,
    );
  }
  await escribirCantidadRespaldos(proveedor, cantidad);
  revalidatePath("/ajustes");
  return completarRespaldos(proveedor);
});

/**
 * Lee con IA el link de consulta de DGI impreso en un ticket que no trae QR.
 * @param fuente Imagen del ticket.
 * @param proveedorElegido Proveedor a usar solo para esta lectura; sin esto, el activo.
 * @returns El link tal como lo transcribió el modelo, o el error si no lo encontró.
 */
export async function interpretarLinkCfeConIA(fuente: FuenteIA, proveedorElegido?: ProveedorIA) {
  return lecturas.interpretarLinkCfeConIA(fuente, proveedorElegido);
}
