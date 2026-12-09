import "server-only";

import { leerAjuste } from "@/lib/config-server";

/**
 * `fetch` con el timeout de `cfeTimeoutMs`. El de Node corta solo recién a los
 * ~5 minutos, y en la recepción por WhatsApp un proveedor colgado frena los
 * mensajes que vienen detrás. El timeout cubre también la lectura del cuerpo.
 */
export async function pedir(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(await leerAjuste("cfeTimeoutMs")),
  });
}
