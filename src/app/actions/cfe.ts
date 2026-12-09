"use server";

import * as cfe from "@/lib/cfe-server";
import type { RespuestaConsultaCFE } from "@/lib/cfe-server";
import type { FuenteIA } from "@/lib/ia-server";
import { esProveedorValido, type ProveedorIA } from "@/lib/proveedores-ia";
import { revalidarCatalogos } from "@/lib/revalidacion";

/**
 * Lee un QR de CFE (o el link impreso equivalente) escaneado en el formulario.
 * Valida contra DGI, matchea o crea el emisor por RUC y trae el detalle del
 * proveedor; ver `consultarCFE` en `lib/cfe-server.ts`. Devuelve el error en
 * vez de lanzarlo: en producción el mensaje de un error lanzado se pierde, y
 * acá es justo lo que hay que mostrar.
 * @param qrTexto Contenido crudo del QR escaneado.
 */
export async function consultarCFE(qrTexto: string): Promise<RespuestaConsultaCFE> {
  if (typeof qrTexto !== "string" || !qrTexto.trim()) {
    return { ok: false, error: "No llegó el contenido del QR." };
  }
  const respuesta = await cfe.consultarCFE(qrTexto);
  if (respuesta.ok) revalidarCatalogos();
  return respuesta;
}

/**
 * Lee con IA la foto de un ticket sin QR y devuelve sus ítems ya resueltos
 * contra el catálogo, listos para precargar el formulario.
 * @param fuente Imagen o texto del ticket.
 * @param proveedor Proveedor de IA a usar; sin esto, el activo.
 */
export async function interpretarTicket(fuente: FuenteIA, proveedor?: ProveedorIA) {
  if (fuente?.tipo !== "imagen" && fuente?.tipo !== "texto") {
    return { ok: false, error: "No llegó la foto del ticket." };
  }
  if (proveedor !== undefined && !esProveedorValido(proveedor)) {
    return { ok: false, error: "Proveedor de IA desconocido." };
  }
  return cfe.interpretarTicket(fuente, proveedor);
}
