"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { vaciarRegistroChat } from "@/app/actions/chat-ia";
import { desenvolver } from "@/lib/resultado";

export function VaciarRegistroChatButton({ deshabilitado }: { deshabilitado: boolean }) {
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [vaciando, startVaciar] = useTransition();

  function handleVaciar() {
    if (!window.confirm("¿Borrar todo el registro del asistente? Las conversaciones no se tocan.")) {
      return;
    }
    setMensaje(null);
    startVaciar(async () => {
      try {
        const borrados = desenvolver(await vaciarRegistroChat());
        setMensaje(
          borrados
            ? `Se ${borrados === 1 ? "borró 1 turno" : `borraron ${borrados} turnos`}.`
            : "No había nada para borrar.",
        );
      } catch {
        setMensaje("No se pudo vaciar el registro.");
      }
    });
  }

  return (
    <div className="flex items-center gap-2">
      {mensaje && (
        <span role="status" className="text-xs text-muted-foreground">
          {mensaje}
        </span>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={vaciando || deshabilitado}
        onClick={handleVaciar}
      >
        <Trash2 className="h-3.5 w-3.5" />
        {vaciando ? "Vaciando..." : "Vaciar registro"}
      </Button>
    </div>
  );
}
