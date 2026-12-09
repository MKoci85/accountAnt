"use client";

import { BadgeLinea } from "@/components/badge-linea";
import { ITEM_PAGO_TARJETA } from "@/lib/clasificacion-comercios";
import { etiquetaUnidad } from "@/lib/precios-referencia";
import { formatearMonto, redondearCentavos } from "@/lib/formato";
import type { LineaGasto } from "@/lib/lineas-gasto";

/**
 * La columna "Tipo" de una línea del gasto: hormiga, peso desconocido,
 * sobreprecio, oferta y "subió de precio", más el acceso al historial.
 *
 * Dónde aparece "oferta" depende de si el gasto ya existe: al cargarlo sólo
 * donde la sugerencia del 15% salta (con veinte líneas, un botón fijo en cada
 * una es ruido); al editarlo, en toda línea catalogada que no esté marcada
 * como cara, porque la primera compra de un ítem no tiene referencia contra la
 * cual sugerir y si no nunca se podría marcar. Una línea ya marcada siempre lo
 * muestra, o no se podría deshacer.
 */
export function MarcasDeLinea({
  linea,
  actualizar,
  caro,
  ofertaSugerida,
  referencia,
  esEdicion,
  puedeNoSaberElPeso,
  alCambiarSinPeso,
  abrirHistorial,
}: {
  linea: LineaGasto;
  actualizar: (cambios: Partial<LineaGasto>) => void;
  /** La línea queda marcada como sobreprecio (calculado o puesto a mano). */
  caro: boolean;
  ofertaSugerida: boolean;
  referencia: number | undefined;
  esEdicion: boolean;
  puedeNoSaberElPeso: boolean;
  /** Se activó o desactivó el peso desconocido: la fila deja de calcular el peso. */
  alCambiarSinPeso: () => void;
  abrirHistorial: () => void;
}) {
  const sinPeso = linea.esPesoDesconocido;
  const comparable =
    !sinPeso && linea.item.nombre !== ITEM_PAGO_TARJETA && linea.item.id > 0;
  const ofreceOferta =
    linea.esOferta || ofertaSugerida || (esEdicion && !caro);

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        aria-pressed={linea.esHormiga}
        disabled={linea.bloqueada}
        onClick={() => actualizar({ esHormiga: !linea.esHormiga })}
      >
        <BadgeLinea tipo="hormiga" activo={linea.esHormiga} />
      </button>
      {puedeNoSaberElPeso && (
        <button
          type="button"
          aria-pressed={sinPeso}
          disabled={linea.bloqueada}
          title="El ticket no dice cuánto pesaba: se registra el gasto pero queda fuera de la comparación de precios"
          onClick={() => {
            alCambiarSinPeso();
            actualizar({
              esPesoDesconocido: !sinPeso,
              cantidad: 1,
              ...(sinPeso
                ? {}
                : {
                    esSobreprecio: false,
                    sobreprecioManual: true,
                    esPrecioBase: false,
                  }),
            });
          }}
        >
          <BadgeLinea
            tipo="pesoDesconocido"
            activo={sinPeso}
            etiquetaInactiva="¿No sabés el peso?"
          />
        </button>
      )}
      {comparable && !linea.esOferta && (
        <button
          type="button"
          aria-pressed={caro}
          disabled={linea.bloqueada}
          onClick={() =>
            actualizar({
              esSobreprecio: !caro,
              sobreprecioManual: true,
              esPrecioBase: false,
            })
          }
        >
          <BadgeLinea tipo="sobreprecio" activo={caro} />
        </button>
      )}
      {comparable && ofreceOferta && (
        <button
          type="button"
          aria-pressed={linea.esOferta}
          disabled={linea.bloqueada}
          title="Una oferta o promoción no queda como precio de referencia: sin esto, las compras siguientes a precio normal se marcarían como sobreprecio"
          onClick={() => actualizar({ esOferta: !linea.esOferta })}
        >
          <BadgeLinea
            tipo="oferta"
            activo={linea.esOferta}
            etiquetaInactiva={ofertaSugerida ? "¿Está en oferta?" : "Marcar oferta"}
          />
        </button>
      )}
      {comparable && (
        <button
          type="button"
          onClick={abrirHistorial}
          className="text-left text-[10.5px] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
        >
          {referencia === undefined
            ? "Ver historial de precios"
            : `ref. ${formatearMonto(redondearCentavos(referencia))} ${etiquetaUnidad(linea.unidad)}`}
        </button>
      )}
      {!sinPeso && !linea.esOferta && (caro || linea.esPrecioBase) && (
        <button
          type="button"
          aria-pressed={linea.esPrecioBase}
          disabled={linea.bloqueada}
          onClick={() =>
            actualizar({
              esPrecioBase: !linea.esPrecioBase,
              esSobreprecio: linea.esPrecioBase,
              sobreprecioManual: linea.esPrecioBase,
            })
          }
        >
          <BadgeLinea
            tipo="precioBase"
            activo={linea.esPrecioBase}
            etiquetaInactiva="¿Subió de precio?"
          />
        </button>
      )}
    </div>
  );
}
