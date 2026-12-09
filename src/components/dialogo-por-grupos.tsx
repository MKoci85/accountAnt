"use client";

import { Fragment, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * El marco de los diálogos que revisan duplicados de a un grupo por vez
 * (ítems similares, gastos combinables): título, paginador "Grupo n de m" y
 * el estado vacío. El índice se acota a los grupos que quedan, porque
 * resolver uno lo saca de la lista y el último no puede quedar apuntando a
 * la nada.
 *
 * Cada grupo se monta con `key={claveGrupo(grupo)}`, así su estado (qué está
 * tildado, qué se conserva) arranca de cero al pasar a otro.
 */
export function DialogoPorGrupos<G>({
  open,
  onOpenChange,
  grupos,
  claveGrupo,
  titulo,
  descripcion,
  vacio,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  grupos: G[];
  claveGrupo: (grupo: G) => string;
  titulo: string;
  descripcion: ReactNode;
  /** Lo que se muestra cuando no queda ningún grupo. */
  vacio: string;
  children: (grupo: G) => ReactNode;
}) {
  const [indice, setIndice] = useState(0);
  const actual = Math.min(indice, Math.max(grupos.length - 1, 0));
  const grupo = grupos[actual];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descripcion}</DialogDescription>
        </DialogHeader>

        {grupo !== undefined ? (
          <>
            {grupos.length > 1 && (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={actual === 0}
                  onClick={() => setIndice(actual - 1)}
                  aria-label="Grupo anterior"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <span>
                  Grupo {actual + 1} de {grupos.length}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={actual >= grupos.length - 1}
                  onClick={() => setIndice(actual + 1)}
                  aria-label="Grupo siguiente"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}
            <Fragment key={claveGrupo(grupo)}>{children(grupo)}</Fragment>
          </>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {vacio}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
