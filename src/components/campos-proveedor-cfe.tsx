"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { CampoFormulario } from "@/components/dialog-formulario";
import {
  PROCESADORES_CONOCIDOS,
  buscarProcesador,
  type FormatoProveedorCfe,
} from "@/lib/procesadores";
import type { ProveedorCfe } from "@/db/tipos";

export type DatosProveedorCfe = {
  nombre: string;
  urlConsulta: string;
  formato: FormatoProveedorCfe;
  probarSinMapeo: boolean;
};

/** Los campos de un proveedor ya guardado, o vacíos para uno nuevo. */
export function datosProveedorCfe(
  proveedor?: ProveedorCfe | null
): DatosProveedorCfe {
  return {
    nombre: proveedor?.nombre ?? "",
    urlConsulta: proveedor?.urlConsulta ?? "",
    formato: proveedor?.formato ?? "otro",
    probarSinMapeo: proveedor?.probarSinMapeo ?? false,
  };
}

/**
 * "Probar con comercios sin proveedor" sólo vale para un formato con consulta
 * automática: con otro no hay cómo saber si el comprobante es suyo. El server
 * vuelve a aplicar la misma regla.
 */
export function probarSinMapeoEfectivo(datos: DatosProveedorCfe) {
  return datos.probarSinMapeo && Boolean(buscarProcesador(datos.formato)?.soportado);
}

/**
 * Los campos de un proveedor de CFE, para el diálogo de `/catalogos` y para
 * el escáner cuando un comercio no trae detalle. `conPrecarga` agrega el
 * selector de procesadores conocidos, que completa nombre, URL y formato:
 * sirve al crear, no al editar uno que ya existe.
 */
export function CamposProveedorCfe({
  datos,
  onChange,
  conPrecarga,
  autoFocus,
}: {
  datos: DatosProveedorCfe;
  onChange: (datos: DatosProveedorCfe) => void;
  conPrecarga: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const soportado = Boolean(buscarProcesador(datos.formato)?.soportado);

  function precargarConocido(idConocido: string) {
    const conocido = buscarProcesador(idConocido);
    if (!conocido) return;
    onChange({
      ...datos,
      nombre: conocido.nombre,
      urlConsulta: conocido.urlEjemplo ?? datos.urlConsulta,
      formato: conocido.id,
    });
  }

  return (
    <>
      {conPrecarga && (
        <CampoFormulario
          label="Proveedor conocido (opcional)"
          htmlFor={`${id}-conocido`}
        >
          <Select
            id={`${id}-conocido`}
            defaultValue=""
            onChange={(e) => precargarConocido(e.target.value)}
          >
            <option value="">Cargar a mano...</option>
            {PROCESADORES_CONOCIDOS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
                {p.soportado ? "" : " (sin detalle de ítems)"}
              </option>
            ))}
          </Select>
        </CampoFormulario>
      )}

      <CampoFormulario label="Nombre" htmlFor={`${id}-nombre`}>
        <Input
          id={`${id}-nombre`}
          value={datos.nombre}
          onChange={(e) => onChange({ ...datos, nombre: e.target.value })}
          placeholder="Ej: Scanntech"
          autoFocus={autoFocus}
        />
      </CampoFormulario>

      <CampoFormulario label="URL de consulta" htmlFor={`${id}-url`}>
        <Input
          id={`${id}-url`}
          value={datos.urlConsulta}
          onChange={(e) => onChange({ ...datos, urlConsulta: e.target.value })}
          placeholder="https://..."
        />
        <p className="text-[11.5px] text-muted-foreground">
          La comparten todos los comercios de este proveedor.
        </p>
      </CampoFormulario>

      <CampoFormulario label="Formato" htmlFor={`${id}-formato`}>
        <Select
          id={`${id}-formato`}
          value={datos.formato}
          onChange={(e) =>
            onChange({
              ...datos,
              formato: e.target.value as FormatoProveedorCfe,
            })
          }
        >
          {PROCESADORES_CONOCIDOS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
              {p.soportado ? "" : " (sin detalle de ítems)"}
            </option>
          ))}
          <option value="otro">Otro / desconocido (sin detalle de ítems)</option>
        </Select>
        <p className="text-[11.5px] text-muted-foreground">
          Cómo pedirle el detalle a este proveedor — elige la implementación
          que usa la app al consultar un comprobante.
        </p>
      </CampoFormulario>

      <label
        className={`flex items-start gap-2 rounded-lg border border-border/60 px-3 py-2.5 text-[13px] ${soportado ? "cursor-pointer" : "opacity-60"}`}
      >
        <input
          type="checkbox"
          checked={soportado && datos.probarSinMapeo}
          disabled={!soportado}
          onChange={(e) =>
            onChange({ ...datos, probarSinMapeo: e.target.checked })
          }
          className="mt-0.5 h-3.5 w-3.5 accent-primary"
        />
        <span>
          Probar con comercios sin proveedor
          <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
            {soportado
              ? "Cuando llega un ticket de un comercio que todavía no tiene proveedor de CFE, se busca también acá. Si lo encuentra, trae el detalle y el proveedor queda asignado al comercio."
              : "Sólo para formatos con consulta automática: con éste no hay cómo saber si el comprobante es suyo."}
          </span>
        </span>
      </label>
    </>
  );
}
