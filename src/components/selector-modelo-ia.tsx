"use client";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { IADisponible } from "@/app/actions/configuracion";
import { PROVEEDOR_POR_DEFECTO, type ProveedorIA } from "@/lib/proveedores-ia";

export type EleccionModelo = { proveedor: ProveedorIA; modelo: string };

/**
 * Proveedor y modelo para una conversación nueva. Cambiar de proveedor pone
 * su modelo de Ajustes; el modelo es texto libre con sugerencias, nunca una
 * lista cerrada.
 */
export function SelectorModeloIA({
  ia,
  valor,
  onCambio,
  deshabilitado,
  idPrefijo,
}: {
  ia: IADisponible;
  valor: EleccionModelo;
  onCambio: (valor: EleccionModelo) => void;
  deshabilitado?: boolean;
  idPrefijo: string;
}) {
  const elegida = ia.opciones.find((o) => o.proveedor === valor.proveedor);
  const listaId = `${idPrefijo}-modelos`;

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="flex flex-1 flex-col gap-1">
        <label
          htmlFor={`${idPrefijo}-proveedor`}
          className="text-[11.5px] text-muted-foreground"
        >
          Proveedor
        </label>
        <Select
          id={`${idPrefijo}-proveedor`}
          value={valor.proveedor}
          disabled={deshabilitado || ia.opciones.length <= 1}
          onChange={(e) => {
            const proveedor = e.target.value as ProveedorIA;
            const nueva = ia.opciones.find((o) => o.proveedor === proveedor);
            onCambio({ proveedor, modelo: nueva?.modelo ?? "" });
          }}
          className="h-9 text-[13px]"
        >
          {ia.opciones.map((o) => (
            <option key={o.proveedor} value={o.proveedor}>
              {o.nombre}
            </option>
          ))}
        </Select>
      </div>

      <div className="flex flex-1 flex-col gap-1">
        <label
          htmlFor={`${idPrefijo}-modelo`}
          className="text-[11.5px] text-muted-foreground"
        >
          Modelo
        </label>
        <Input
          id={`${idPrefijo}-modelo`}
          list={listaId}
          value={valor.modelo}
          disabled={deshabilitado}
          placeholder={elegida?.modelo ?? ""}
          onChange={(e) => onCambio({ ...valor, modelo: e.target.value })}
          className="h-9 text-[13px]"
        />
        <datalist id={listaId}>
          {(elegida?.modelosSugeridos ?? []).map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </div>
    </div>
  );
}

/**
 * @returns el proveedor activo con su modelo, o el primero con API key.
 */
export function eleccionInicial(ia: IADisponible | null): EleccionModelo {
  const opcion = ia?.opciones[0];
  return {
    proveedor: opcion?.proveedor ?? ia?.activo ?? PROVEEDOR_POR_DEFECTO,
    modelo: opcion?.modelo ?? "",
  };
}
