"use client";

import { desenvolver } from "@/lib/resultado";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquarePlus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmarBorradoDialog } from "@/components/confirmar-borrado-dialog";
import { DialogoNuevaConversacion } from "@/components/dialogo-nueva-conversacion";
import {
  borrarConversacion,
  renombrarConversacion,
  type ResumenConversacion,
} from "@/app/actions/chat-ia";
import type { ProveedorDisponibleIA } from "@/app/actions/configuracion";
import type { ProveedorIA } from "@/lib/proveedores-ia";
import { formatearFechaLarga } from "@/lib/formato";
import { cn } from "@/lib/utils";

/**
 * La columna de conversaciones del asistente: abrir, crear (eligiendo
 * proveedor y modelo, que quedan fijos para esa conversación), renombrar y
 * borrar.
 */
export function ListaConversaciones({
  conversaciones,
  activaId,
  proveedores,
  proveedorActivo,
  onCreada,
}: {
  conversaciones: ResumenConversacion[];
  activaId: number | null;
  proveedores: ProveedorDisponibleIA[];
  proveedorActivo: ProveedorIA;
  onCreada: (id: number) => void;
}) {
  const router = useRouter();
  const [creando, setCreando] = useState(false);
  const [aBorrar, setABorrar] = useState<ResumenConversacion | null>(null);
  const [renombrando, setRenombrando] = useState<number | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        size="sm"
        className="w-full justify-start gap-2"
        onClick={() => setCreando(true)}
      >
        <MessageSquarePlus className="h-4 w-4" />
        Nueva conversación
      </Button>

      <div className="flex flex-col gap-1">
        {conversaciones.map((c) => (
          <div
            key={c.id}
            className={cn(
              "group flex items-center gap-1 rounded-lg border px-2.5 py-2 transition-colors",
              c.id === activaId
                ? "border-border bg-muted"
                : "border-transparent hover:bg-muted/50",
            )}
          >
            {renombrando === c.id ? (
              <TituloEditable
                id={c.id}
                titulo={c.titulo}
                onCerrar={() => setRenombrando(null)}
              />
            ) : (
              <>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => router.push(`/reportes/asistente/${c.id}`)}
                >
                  <div className="truncate text-[12.5px] font-medium">
                    {c.titulo}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {formatearFechaLarga(new Date(c.actualizadaEn))} · {c.modelo}
                  </div>
                </button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Renombrar ${c.titulo}`}
                  className="shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
                  onClick={() => setRenombrando(c.id)}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Borrar ${c.titulo}`}
                  className="shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
                  onClick={() => setABorrar(c)}
                >
                  <Trash2 />
                </Button>
              </>
            )}
          </div>
        ))}
      </div>

      {creando && (
        <DialogoNuevaConversacion
          open
          onOpenChange={setCreando}
          proveedores={proveedores}
          proveedorActivo={proveedorActivo}
          onCreada={onCreada}
        />
      )}

      <ConfirmarBorradoDialog
        open={aBorrar !== null}
        onOpenChange={(open) => !open && setABorrar(null)}
        titulo="¿Borrar esta conversación?"
        descripcion="Se borran todos sus mensajes. No se puede deshacer."
        onConfirmar={async () => {
          if (!aBorrar) return;
          const borrada = aBorrar.id;
          desenvolver(await borrarConversacion(borrada));
          setABorrar(null);
          if (borrada === activaId) router.push("/reportes/asistente");
          else router.refresh();
        }}
      />
    </div>
  );
}

function TituloEditable({
  id,
  titulo,
  onCerrar,
}: {
  id: number;
  titulo: string;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const [texto, setTexto] = useState(titulo);
  const [guardando, startGuardado] = useTransition();

  function guardar() {
    const limpio = texto.trim();
    if (!limpio || limpio === titulo) {
      onCerrar();
      return;
    }
    startGuardado(async () => {
      desenvolver(await renombrarConversacion(id, limpio));
      onCerrar();
      router.refresh();
    });
  }

  return (
    <Input
      autoFocus
      value={texto}
      disabled={guardando}
      aria-label="Nombre de la conversación"
      className="h-7 text-[12.5px]"
      onChange={(e) => setTexto(e.target.value)}
      onBlur={guardar}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          guardar();
        }
        if (e.key === "Escape") onCerrar();
      }}
    />
  );
}
