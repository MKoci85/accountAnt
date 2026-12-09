"use client";

import { useEffect, useState } from "react";

/**
 * Pregunta antes de salir de un formulario con cambios sin guardar: al cerrar
 * o recargar la pestaña (`beforeunload`) y al tocar un link que llame a
 * `confirmarSalida`.
 *
 * Que haya cambios es una comparación contra la huella del primer render, no
 * una marca que cada escritura tenga que acordarse de poner: con una docena de
 * funciones escribiendo el estado, la que se olvidara dejaría el aviso mudo. Y
 * un formulario que llega precargado (la revisión de una importación) no avisa
 * hasta que de verdad se toque algo.
 * @param huella el estado que importa, serializado.
 * @param suspendido no avisa (mientras se guarda, por ejemplo).
 */
export function useAvisoSalida(huella: string, suspendido: boolean) {
  const [huellaInicial] = useState(huella);
  const hayCambios = huella !== huellaInicial && !suspendido;

  useEffect(() => {
    if (!hayCambios) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [hayCambios]);

  return function confirmarSalida(e: React.MouseEvent) {
    if (!hayCambios) return;
    const seguir = window.confirm(
      "Hay ítems cargados que todavía no se guardaron. ¿Salir y perderlos?"
    );
    if (!seguir) e.preventDefault();
  };
}
