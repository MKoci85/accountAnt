import "server-only";

import type { FormatoProveedorCfe } from "@/lib/procesadores";
import type { DatosQR } from "@/lib/cfe/qr";
import { esTimeout, type DetalleComprobante } from "@/lib/cfe/comprobante";
import { pedir } from "@/lib/cfe/pedir-server";
import { consultarScanntech } from "@/lib/cfe/procesadores/scanntech";
import { consultarTaface } from "@/lib/cfe/procesadores/taface";
import { consultarUcfe } from "@/lib/cfe/procesadores/ucfe";
import { consultarFacturalista } from "@/lib/cfe/procesadores/facturalista";
import { consultarIjserv } from "@/lib/cfe/procesadores/ijserv";
import { consultarOdoo } from "@/lib/cfe/procesadores/odoo";

/**
 * Consulta el detalle de un comprobante contra el proveedor de CFE del emisor.
 * @param urlBase URL de consulta del proveedor (`proveedoresCfe.urlConsulta`)
 * @param datos campos del CFE (de `parsearQR`)
 * @param formato implementación de consulta/parseo a usar
 * @returns detalle del comprobante (comercio, ítems, total, moneda)
 */
export async function consultarProcesador(
  urlBase: string,
  datos: DatosQR,
  formato: FormatoProveedorCfe
): Promise<DetalleComprobante> {
  try {
    return await consultarSegunFormato(urlBase, datos, formato);
  } catch (e) {
    if (esTimeout(e)) {
      throw new Error(
        "El proveedor de CFE no respondió a tiempo. Probá de nuevo en un momento."
      );
    }
    throw e;
  }
}

function consultarSegunFormato(
  urlBase: string,
  datos: DatosQR,
  formato: FormatoProveedorCfe
): Promise<DetalleComprobante> {
  switch (formato) {
    case "scanntech":
      return consultarScanntech(pedir, urlBase, datos);
    case "taface":
      return consultarTaface(pedir, urlBase, datos);
    case "ucfe":
      return consultarUcfe(pedir, urlBase, datos);
    case "facturalista":
      return consultarFacturalista(pedir, urlBase, datos);
    case "ijserv":
      return consultarIjserv(pedir, urlBase, datos);
    case "odoo":
      return consultarOdoo(pedir, urlBase, datos);
    default:
      throw new Error(
        "Este proveedor de CFE todavía no tiene consulta automática implementada"
      );
  }
}
