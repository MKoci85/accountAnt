"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { mensajeDe } from "@/lib/resultado";

type Respuesta<T> = { clave: string; valor?: T; error: string | null };

/**
 * Pide algo al servidor cada vez que cambia `clave` y se queda con la última
 * respuesta. Una respuesta que llega después de que la clave cambió se
 * descarta: sin eso, una búsqueda lenta de "lec" podía pisar la de "leche".
 * Un rechazo queda en `error` en vez de terminar en un rechazo no manejado.
 *
 * `pedir` y `alResolver` pueden ser funciones nuevas en cada render: se leen
 * con `useEffectEvent`, así que ven las props y el estado vigentes y no
 * vuelven a disparar el pedido. Lo único que lo dispara es la clave (o
 * `recargar`).
 * @param clave qué pedir, como texto comparable; `null` no pide nada y olvida
 * la respuesta anterior.
 * @param pedir hace el pedido para la clave vigente.
 * @param alResolver opcional: se llama con cada respuesta que no se descartó,
 * para derivar estado de ella.
 * @returns la última respuesta (puede ser de una clave anterior: `claveRespuesta`
 * dice de cuál), el error del último pedido y `recargar`, que repite el pedido
 * de la clave vigente.
 */
export function usePedido<T>(
  clave: string | null,
  pedir: (clave: string) => Promise<T>,
  alResolver?: (valor: T) => void
) {
  const [respuesta, setRespuesta] = useState<Respuesta<T> | null>(null);
  const [vuelta, setVuelta] = useState(0);
  if (clave === null && respuesta !== null) setRespuesta(null);

  const pedirVigente = useEffectEvent(pedir);
  const resolverVigente = useEffectEvent((valor: T) => alResolver?.(valor));

  useEffect(() => {
    if (clave === null) return;
    let cancelado = false;
    pedirVigente(clave).then(
      (valor) => {
        if (cancelado) return;
        setRespuesta({ clave, valor, error: null });
        resolverVigente(valor);
      },
      (e) => {
        if (cancelado) return;
        setRespuesta({ clave, error: mensajeDe(e, "No se pudo consultar") });
      }
    );
    return () => {
      cancelado = true;
    };
  }, [clave, vuelta]);

  return {
    valor: respuesta?.valor,
    claveRespuesta: respuesta?.clave ?? null,
    error: respuesta?.error ?? null,
    recargar: () => setVuelta((v) => v + 1),
  };
}
