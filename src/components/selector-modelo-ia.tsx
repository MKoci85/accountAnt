"use client";

import { Input } from "@/components/ui/input";
import type { IADisponible } from "@/app/actions/configuracion";

export function SelectorModeloIA({
  ia,
  valor,
  onCambio,
  deshabilitado,
  idPrefijo,
}: {
  ia: IADisponible;
  valor: string;
  onCambio: (modelo: string) => void;
  deshabilitado?: boolean;
  idPrefijo: string;
}) {
  const listaId = `${idPrefijo}-modelos`;

  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={`${idPrefijo}-modelo`}
        className="text-[11.5px] text-muted-foreground"
      >
        Modelo
      </label>
      <Input
        id={`${idPrefijo}-modelo`}
        list={listaId}
        value={valor}
        disabled={deshabilitado}
        placeholder={ia.modelo}
        onChange={(e) => onCambio(e.target.value)}
        className="h-9 text-[13px]"
      />
      <datalist id={listaId}>
        {ia.modelosSugeridos.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
    </div>
  );
}
