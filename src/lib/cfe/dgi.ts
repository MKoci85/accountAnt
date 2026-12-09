import "server-only";

import { leerAjuste } from "@/lib/config-server";
import { pedir } from "@/lib/cfe/pedir-server";
import type { DatosQR } from "@/lib/cfe/qr";

export type ValidacionDgi = {
  valido: boolean;
  mensaje: string;
};

/**
 * Valida un CFE contra la web pública de DGI.
 * @param datos campos del CFE (de `parsearQR`)
 * @returns si es válido y el mensaje devuelto por DGI
 */
export async function validarConDgi(datos: DatosQR): Promise<ValidacionDgi> {
  const query = [
    datos.ruc,
    datos.tipoCfe,
    datos.serie,
    datos.numero,
    datos.monto,
    datos.fecha,
    datos.hash,
  ];

  const url = `${await leerAjuste("dgiUrl")}?${query
    .map(encodeURIComponent)
    .join(",")}`;

  const res = await pedir(url, { method: "GET" });
  if (!res.ok) {
    return { valido: false, mensaje: `DGI respondió ${res.status}` };
  }

  const html = await res.text();
  const match = html.match(/id="MENSAJERESPUESTA"[^>]*>([^<]+)</);
  const mensaje = match?.[1]?.trim() ?? "No se pudo interpretar la respuesta de DGI";

  return {
    valido: /autorizada/i.test(mensaje),
    mensaje,
  };
}
