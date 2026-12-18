"use client";

import { desenvolver } from "@/lib/resultado";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  eleccionInicial,
  SelectorModeloIA,
} from "@/components/selector-modelo-ia";
import { useEnvioDialog } from "@/hooks/use-envio-dialog";
import { crearConversacion } from "@/app/actions/chat-ia";
import type { IADisponible } from "@/app/actions/configuracion";

export function DialogoNuevaConversacion({
  open,
  onOpenChange,
  ia,
  onCreada,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ia: IADisponible | null;
  onCreada: (id: number) => void;
}) {
  const { error, isPending, enviar } = useEnvioDialog(
    "No se pudo crear la conversación",
  );
  const [eleccion, setEleccion] = useState(() => eleccionInicial(ia));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Nueva conversación</DialogTitle>
          <DialogDescription>
            Quedan fijados para todo el hilo: cambiar de modelo a mitad de
            camino mezclaría comportamientos, así que se eligen acá. No cambian
            los predeterminados de Ajustes.
          </DialogDescription>
        </DialogHeader>

        {ia === null ? (
          <p className="text-[12px] text-amber-500">
            No hay ninguna API key configurada. Cargá una en Ajustes para poder
            usar el asistente.
          </p>
        ) : (
          <SelectorModeloIA
            idPrefijo="nueva-conversacion"
            ia={ia}
            valor={eleccion}
            onCambio={setEleccion}
            deshabilitado={isPending}
          />
        )}

        {error && <p className="text-[12px] text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={isPending || ia === null}
            onClick={() =>
              enviar(async () => {
                const id = desenvolver(await crearConversacion(eleccion));
                onOpenChange(false);
                onCreada(id);
              })
            }
          >
            {isPending ? "Creando…" : "Empezar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}