"use client";

import { useState } from "react";
import { ComboboxBusqueda } from "@/components/combobox-busqueda";
import { buscarEmisores, crearEmisor } from "@/app/actions/emisores";
import { useBusquedaRemota } from "@/hooks/use-busqueda-remota";
import { desenvolver, mensajeDe } from "@/lib/resultado";
import type { Emisor } from "@/db/tipos";

/**
 * El buscador de comercio del formulario de gasto y del gasto fijo: busca en
 * el servidor, ofrece crear el comercio tipeado, y deja de buscar mientras
 * hay uno elegido — ahí el texto es su nombre, no una búsqueda.
 *
 * El texto y lo elegido los guarda quien lo usa, porque los dos los escriben
 * desde afuera (una captura elige el comercio del ticket). `ComercioDeLinea`,
 * el de estado de cuenta, queda aparte: filtra una lista que ya tiene en vez
 * de buscar, y elegir un comercio nuevo no lo crea hasta importar.
 */
export function SelectorComercio({
  id,
  query,
  elegido,
  onEscribir,
  onElegir,
  inputClassName,
  panelClassName,
}: {
  id: string;
  query: string;
  /** Hay un comercio elegido: suspende la búsqueda. */
  elegido: boolean;
  /** El texto cambió; quien lo usa descarta el comercio elegido. */
  onEscribir: (query: string) => void;
  /** Elegido de la lista o recién creado. */
  onElegir: (emisor: Emisor) => void;
  inputClassName?: string;
  panelClassName?: string;
}) {
  const [errorCrear, setErrorCrear] = useState<string | null>(null);
  const busqueda = useBusquedaRemota(query, buscarEmisores, {
    suspendido: elegido,
  });

  async function crearAlVuelo() {
    const nombre = query.trim();
    if (!nombre) return;
    setErrorCrear(null);
    try {
      onElegir(desenvolver(await crearEmisor({ nombre })));
    } catch (e) {
      setErrorCrear(mensajeDe(e, "No se pudo crear el comercio"));
    }
  }

  const error = errorCrear ?? busqueda.error;

  return (
    <>
      <ComboboxBusqueda
        id={id}
        query={query}
        onQueryChange={(valor) => {
          setErrorCrear(null);
          onEscribir(valor);
        }}
        resultados={busqueda.resultados}
        claveOpcion={(e) => e.id}
        etiquetaOpcion={(e) => e.nombre}
        onElegir={onElegir}
        accionFinal={{
          etiqueta: `+ Crear comercio "${query.trim()}"`,
          onElegir: crearAlVuelo,
        }}
        placeholder="Buscar comercio..."
        suspendido={elegido}
        inputClassName={inputClassName}
        panelClassName={panelClassName}
      />
      {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
    </>
  );
}
