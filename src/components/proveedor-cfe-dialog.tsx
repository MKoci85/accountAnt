"use client";

import { desenvolver } from "@/lib/resultado";
import { useState } from "react";
import { DialogFormulario } from "@/components/dialog-formulario";
import {
  CamposProveedorCfe,
  datosProveedorCfe,
  probarSinMapeoEfectivo,
} from "@/components/campos-proveedor-cfe";
import { useEnvioDialog } from "@/hooks/use-envio-dialog";
import { editarProveedorCfe, obtenerOCrearProveedorCfe } from "@/app/actions/proveedores-cfe";
import type { ProveedorCfe } from "@/db/tipos";

export function ProveedorCfeDialog({
  open,
  onOpenChange,
  proveedorExistente,
  onGuardado,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proveedorExistente?: ProveedorCfe | null;
  onGuardado?: (proveedor: ProveedorCfe) => void;
}) {
  const modoEdicion = !!proveedorExistente;
  const [datos, setDatos] = useState(() => datosProveedorCfe(proveedorExistente));
  const { error, setError, isPending, enviar } = useEnvioDialog(
    "No se pudo guardar el proveedor"
  );

  function handleOpenChange(next: boolean) {
    if (next) {
      setDatos(datosProveedorCfe(proveedorExistente));
      setError(null);
    }
    onOpenChange(next);
  }

  function handleSubmit() {
    enviar(async () => {
      const enviados = { ...datos, probarSinMapeo: probarSinMapeoEfectivo(datos) };
      const proveedor = proveedorExistente
        ? desenvolver(await editarProveedorCfe(proveedorExistente.id, enviados))
        : desenvolver(await obtenerOCrearProveedorCfe(enviados));
      onGuardado?.(proveedor);
      onOpenChange(false);
    });
  }

  return (
    <DialogFormulario
      open={open}
      onOpenChange={handleOpenChange}
      titulo={modoEdicion ? "Editar proveedor de CFE" : "Nuevo proveedor de CFE"}
      etiquetaGuardar={modoEdicion ? "Guardar cambios" : "Crear proveedor"}
      puedeGuardar={!!datos.nombre.trim() && !!datos.urlConsulta.trim()}
      isPending={isPending}
      error={error}
      onGuardar={handleSubmit}
    >
      <CamposProveedorCfe
        datos={datos}
        onChange={setDatos}
        conPrecarga={!modoEdicion}
        autoFocus
      />
    </DialogFormulario>
  );
}
