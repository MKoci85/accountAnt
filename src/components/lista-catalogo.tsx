"use client";

import { ConfirmarBorradoDialog } from "@/components/confirmar-borrado-dialog";

export function ordenarPorNombre<T extends { nombre: string | null }>(lista: T[]) {
  return [...lista].sort((a, b) => (a.nombre ?? "").localeCompare(b.nombre ?? ""));
}

/**
 * La confirmación de borrado de las pestañas de /catalogos. El mensaje de por
 * qué no se pudo (un registro en uso) lo muestra el propio diálogo.
 */
export function ConfirmarBorradoCatalogo<T extends { nombre: string }>({
  registro,
  sustantivo,
  onCerrar,
  onConfirmar,
}: {
  registro: T | null;
  sustantivo: string;
  onCerrar: () => void;
  onConfirmar: (registro: T) => Promise<void>;
}) {
  if (!registro) return null;
  return (
    <ConfirmarBorradoDialog
      open
      onOpenChange={(open) => {
        if (!open) onCerrar();
      }}
      titulo={`Borrar ${sustantivo} "${registro.nombre}"`}
      descripcion="Esta acción no se puede deshacer. Si el registro está en uso, no se va a poder borrar."
      onConfirmar={() => onConfirmar(registro)}
    />
  );
}
