"use client";

import { useDebounced } from "@/hooks/use-debounced";
import { usePedido } from "@/hooks/use-pedido";

/**
 * La búsqueda de un `ComboboxBusqueda` contra un server action: espera a que
 * se deje de tipear, descarta las respuestas viejas y devuelve el error en
 * vez de rechazar.
 * @param query lo que está escrito en el buscador.
 * @param buscar el action que busca; puede ser una función nueva en cada render.
 * @param opciones.suspendido no busca ni devuelve resultados (por ejemplo,
 * con un comercio ya elegido el texto es su nombre, no una búsqueda).
 * @returns los resultados de la última búsqueda (vacíos sin texto o
 * suspendida) y el error de la última, si falló.
 */
export function useBusquedaRemota<T>(
  query: string,
  buscar: (query: string) => Promise<T[]>,
  { suspendido = false }: { suspendido?: boolean } = {}
) {
  const texto = useDebounced(query.trim());
  const activa = texto !== "" && !suspendido;
  const { valor, error } = usePedido(activa ? texto : null, buscar);
  return {
    resultados: activa ? (valor ?? []) : [],
    error: activa ? error : null,
  };
}
