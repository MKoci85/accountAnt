"use client";

import { useMemo } from "react";
import { obtenerReferenciasDePrecio } from "@/app/actions/precios";
import { usePedido } from "@/hooks/use-pedido";
import { ITEM_PAGO_TARJETA } from "@/lib/clasificacion-comercios";
import { montoDeLinea, type LineaGasto } from "@/lib/lineas-gasto";
import {
  claveReferencia,
  MARGEN_OFERTA_DEFAULT,
  MARGEN_SOBREPRECIO_POR_PESO_DEFAULT,
  pareceOferta,
  superaReferencia,
} from "@/lib/precios-referencia";

/**
 * Las referencias de precio de los ítems cargados y lo que el formulario
 * deriva de ellas por línea. El sobreprecio se decide acá, en el cliente, y es
 * lo que se manda al guardar: si las referencias no llegan, `error` lo dice,
 * porque sin ellas un gasto se guardaría sin marcar.
 * @param claveIds los ids de catálogo cargados (`claveIdsDeCatalogo`).
 * @param gastoId el gasto que se está editando, para que no sea su propia
 * referencia.
 */
export function useReferenciasPrecio(
  claveIds: string,
  fecha: string,
  gastoId: number | undefined
) {
  const precios = usePedido(
    claveIds && fecha ? `${claveIds}|${fecha}|${gastoId ?? ""}` : null,
    () =>
      obtenerReferenciasDePrecio(
        claveIds.split(",").filter(Boolean).map(Number),
        fecha,
        gastoId
      )
  );
  const referencias = useMemo(
    () =>
      new Map(
        (precios.valor?.referencias ?? []).map((ref) => [
          claveReferencia(ref.itemCatalogoId, ref.unidad),
          ref.precio,
        ])
      ),
    [precios.valor]
  );
  const margenSobreprecio =
    precios.valor?.margen ?? MARGEN_SOBREPRECIO_POR_PESO_DEFAULT;
  const margenOferta = precios.valor?.margenOferta ?? MARGEN_OFERTA_DEFAULT;

  function referenciaDeLinea(linea: LineaGasto) {
    if (linea.item.id <= 0 || linea.item.nombre === ITEM_PAGO_TARJETA) {
      return undefined;
    }
    return referencias.get(claveReferencia(linea.item.id, linea.unidad));
  }

  /**
   * @returns true si el precio de la línea está tan por debajo de la referencia
   * que conviene ofrecerle al usuario marcarla como oferta. Es una sugerencia:
   * la marca sólo la pone él, porque la otra explicación posible es que el
   * precio del producto haya bajado de verdad y entonces sí debe ser referencia.
   */
  function ofertaSugeridaDeLinea(linea: LineaGasto) {
    if (linea.esPesoDesconocido) return false;
    const referencia = referenciaDeLinea(linea);
    if (referencia === undefined) return false;
    return pareceOferta(montoDeLinea(linea.precio), referencia, margenOferta);
  }

  function sobreprecioDeLinea(linea: LineaGasto) {
    if (linea.esPesoDesconocido) return false;
    if (linea.esOferta) return false;
    if (linea.esPrecioBase) return false;
    if (linea.sobreprecioManual) return linea.esSobreprecio;
    if (linea.esSobreprecio) return true;
    const referencia = referenciaDeLinea(linea);
    const precio = montoDeLinea(linea.precio);
    if (referencia === undefined || precio <= 0) return false;
    return superaReferencia(precio, referencia, linea.unidad, margenSobreprecio);
  }

  return {
    error: precios.error,
    referenciaDeLinea,
    ofertaSugeridaDeLinea,
    sobreprecioDeLinea,
  };
}
