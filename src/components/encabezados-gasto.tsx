import { Inbox, Image as IconoFoto, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { EntranteParaRevision } from "@/app/actions/entrantes";

export type RevisionImportacion = {
  gastoIds: number[];
  paso: number;
  detalle: boolean;
};

/**
 * Adónde lleva "Guardar y siguiente" / "Saltear": el próximo gasto de la
 * importación, o de vuelta al estado de cuenta después del último.
 */
export function destinoSiguiente(revision: RevisionImportacion): string {
  const siguiente = revision.gastoIds[revision.paso + 1];
  if (siguiente === undefined) {
    return `/estado-cuenta?importados=${revision.gastoIds.length}`;
  }
  return `/gastos/${siguiente}/editar?revision=${revision.gastoIds.join(
    ","
  )}&paso=${revision.paso + 1}${revision.detalle ? "&detalle=1" : ""}`;
}

export function EncabezadoEntrante({
  entrante,
}: {
  entrante: EntranteParaRevision;
}) {
  return (
    <Card className="px-5 py-3.5">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Inbox className="h-4 w-4 text-muted-foreground" />
        Viene de la bandeja de entrada
        {entrante.tieneFoto && (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            nativeButton={false}
            render={
              <a
                href={`/bandeja/${entrante.id}/foto`}
                target="_blank"
                rel="noreferrer"
              >
                <IconoFoto className="h-3.5 w-3.5" />
                Ver ticket
              </a>
            }
          />
        )}
      </div>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">
        Todavía no es un gasto: revisalo y guardalo. Si salís sin guardar, sigue
        esperando en la bandeja.
      </p>
      {entrante.aviso && (
        <p className="mt-2 text-[12.5px] text-amber-600 dark:text-amber-400">
          {entrante.aviso}
        </p>
      )}
    </Card>
  );
}

export function EncabezadoRevision({
  revision,
}: {
  revision: RevisionImportacion;
}) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="h-4 w-4 text-muted-foreground" />
          Revisando la importación
          <Badge variant="secondary">
            {revision.paso + 1} de {revision.gastoIds.length}
          </Badge>
        </div>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
          El movimiento ya se importó como gasto. Ajustá comercio, categoría o
          desglosalo en ítems, y pasá al siguiente.
        </p>
      </div>
      <div className="flex gap-1">
        {revision.gastoIds.map((id, i) => (
          <span
            key={id}
            className={`h-1.5 w-6 rounded-full ${
              i < revision.paso
                ? "bg-primary/40"
                : i === revision.paso
                  ? "bg-primary"
                  : "bg-muted"
            }`}
          />
        ))}
      </div>
    </Card>
  );
}
