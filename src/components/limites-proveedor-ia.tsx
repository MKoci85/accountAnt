"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import type { EstadoProveedorIA } from "@/app/actions/configuracion";

/**
 * Los límites de cuota de un proveedor que el limitador compara antes de cada
 * consulta. Un proveedor que no declara ninguno no se frena nunca, y entonces
 * este bloque no aparece: la ausencia del dato es el dato.
 */
export function LimitesProveedor({
  estado,
  tpm,
  onTpm,
  rpd,
  onRpd,
}: {
  estado: EstadoProveedorIA;
  tpm: string;
  onTpm: (valor: string) => void;
  rpd: string;
  onRpd: (valor: string) => void;
}) {
  const id = useId();
  if (
    estado.tpmPorDefecto === null &&
    estado.rpdPorDefecto === null &&
    estado.rpmPorDefecto === null
  ) {
    return null;
  }
  return (
    <div className="grid items-start gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {estado.tpmPorDefecto !== null && (
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${id}-tpm`}
            className="text-[11.5px] text-muted-foreground"
          >
            Tokens por minuto
          </label>
          <Input
            id={`${id}-tpm`}
            type="number"
            inputMode="numeric"
            min={1}
            value={tpm}
            onChange={(e) => onTpm(e.target.value)}
            placeholder={String(estado.tpmPorDefecto)}
            className="text-[13px] tabular-nums"
          />
          <p className="text-[11.5px] text-muted-foreground">
            Varía por modelo. Default para{" "}
            <span className="font-mono">{estado.modeloPorDefecto}</span>:{" "}
            {estado.tpmPorDefecto.toLocaleString("es-UY")} — vaciá el campo
            para volver a él.
          </p>
        </div>
      )}
      {estado.rpdPorDefecto !== null && (
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${id}-rpd`}
            className="text-[11.5px] text-muted-foreground"
          >
            Consultas por día
          </label>
          <Input
            id={`${id}-rpd`}
            type="number"
            inputMode="numeric"
            min={1}
            value={rpd}
            onChange={(e) => onRpd(e.target.value)}
            placeholder={String(estado.rpdPorDefecto)}
            className="text-[13px] tabular-nums"
          />
          <p className="text-[11.5px] text-muted-foreground">
            Default: {estado.rpdPorDefecto.toLocaleString("es-UY")}.
          </p>
        </div>
      )}
      {estado.rpmPorDefecto !== null && (
        <div className="flex flex-col gap-1">
          <span className="text-[11.5px] text-muted-foreground">
            Consultas por minuto
          </span>
          <div className="flex h-9 items-center rounded-md border border-border/60 bg-muted/30 px-3 text-[13px] tabular-nums text-muted-foreground">
            {estado.rpmPorDefecto}
          </div>
          <p className="text-[11.5px] text-muted-foreground">
            Fijo por el proveedor: no se puede subir.
          </p>
        </div>
      )}
    </div>
  );
}
